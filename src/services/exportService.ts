import JSZip from 'jszip'
import type { PhotoItem, AppSettings } from '../types/photo.ts'
import { ImageEditingService } from './imageEditingService.ts'
import { outputDimensions, safeFilenamePart, type EncodedImageInfo } from './exportIntegrity.ts'

export interface ExportProgress {
  current: number
  total: number
  currentFilename: string
  percentage: number
  stage?: 'rendering' | 'packaging' | 'done'
}
export interface VerifiedExportFile extends EncodedImageInfo {
  photoId:string
  filename:string
  originalWidth:number
  originalHeight:number
}
export interface ExportResult {
  total: number
  successCount: number
  failureCount: number
  failedFiles: { filename: string; reason: string; photoId: string }[]
  verifiedFiles?: VerifiedExportFile[]
  archiveBytes?: number
  archiveFilename?: string
}
export interface ExportOptions {
  signal?:AbortSignal
  part?:number
  /** Byte budget for encoded files (ZIP overhead not included). */
  maxEncodedBytes?:number
}
export const MAX_ZIP_ENCODED_BYTES=256*1024*1024

export class ExportService {
  private static async loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Falha ao carregar a imagem original para exportação'))
      img.src = url
    })
  }

  public static getExportFilename(originalName: string, suffix: string, format: string): string {
    // Original basename only; never allow directory traversal via name or suffix.
    const basename=originalName.split(/[/\\]/).pop()||'foto'
    const lastDot=basename.lastIndexOf('.')
    const raw=lastDot>0?basename.substring(0,lastDot):basename
    let stem=(safeFilenamePart(raw)||'foto')+safeFilenamePart(suffix)
    stem=stem.slice(0,160).replace(/[. ]+$/g,'')||'foto'
    if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem))stem='_'+stem
    const ext=format==='image/png'?'png':format==='image/webp'?'webp':'jpg'
    return stem+'.'+ext
  }

  private static download(blob:Blob,filename:string,delay=10000) {
    const url=URL.createObjectURL(blob)
    const link=document.createElement('a')
    link.href=url;link.download=filename
    document.body.appendChild(link)
    try{link.click()}finally{
      document.body.removeChild(link)
      setTimeout(()=>URL.revokeObjectURL(url),delay)
    }
  }

  public static async exportSinglePhoto(photo: PhotoItem, settings: AppSettings): Promise<void> {
    const img = await this.loadImage(photo.originalUrl)
    try {
      const blob = await ImageEditingService.exportProcessedImage(img,photo.userAdjustments,settings.exportFormat,settings.exportQuality/100)
      this.download(blob,this.getExportFilename(photo.filename,settings.exportSuffix,settings.exportFormat),5000)
    }finally{img.src=''}
  }

  /** One verified ZIP at a time; no unnecessary reanalysis or changes to originals. */
  public static async exportBatchToZip(
    photos: PhotoItem[],
    settings: AppSettings,
    onProgress?: (p: ExportProgress) => void,
    options:ExportOptions={}
  ): Promise<ExportResult> {
    const result: ExportResult = {total:photos?.length||0,successCount:0,failureCount:0,failedFiles:[],verifiedFiles:[]}
    if (!photos?.length) return result
    const {signal,part}=options
    const budget=options.maxEncodedBytes??MAX_ZIP_ENCODED_BYTES
    const zip=new JSZip(),folder=zip.folder('fotos_editadas_ai')||zip
    const total=photos.length,usedNames=new Set<string>()
    const fail=(photo:PhotoItem,reason:string)=>{
      result.failureCount++
      result.failedFiles.push({photoId:photo.id,filename:photo.filename,reason})
    }
    let bytes=0
    for(let i=0;i<total;i++){
      signal?.throwIfAborted()
      const photo=photos[i]
      const progress=(fraction:number)=>onProgress?.({current:i+1,total,currentFilename:photo.filename,percentage:Math.round((i+Math.max(0,Math.min(1,fraction)))/total*90),stage:'rendering'})
      progress(0)
      let img:HTMLImageElement|undefined
      try{
        img=await this.loadImage(photo.originalUrl)
        signal?.throwIfAborted()
        const originalWidth=img.naturalWidth||img.width,originalHeight=img.naturalHeight||img.height
        const blob=await ImageEditingService.exportProcessedImage(img,photo.userAdjustments,settings.exportFormat,settings.exportQuality/100,{signal,onProgress:progress})
        signal?.throwIfAborted()
        // Bound peak ZIP memory. Oversized photos can still be exported individually.
        if(blob.size>budget)throw new Error('Foto maior que o limite de segurança do ZIP. Exporte-a individualmente.')
        if(bytes+blob.size>budget){
          fail(photo,'Limite de segurança do pacote atingido. Exporte os itens restantes em outro ZIP.')
          for(const rest of photos.slice(i+1))fail(rest,'Não incluída: limite de segurança do pacote atingido. Exporte em outro ZIP.')
          break
        }
        const desired=this.getExportFilename(photo.filename,settings.exportSuffix,settings.exportFormat)
        const dot=desired.lastIndexOf('.')
        let name=desired,copy=2
        while(usedNames.has(name.toLowerCase()))name=`${desired.slice(0,dot)}_${copy++}${desired.slice(dot)}`
        const data=await blob.arrayBuffer()
        signal?.throwIfAborted()
        folder.file(name,data)
        usedNames.add(name.toLowerCase());bytes+=blob.size
        const dimensions=outputDimensions(originalWidth,originalHeight,photo.userAdjustments.rotation)
        result.verifiedFiles!.push({photoId:photo.id,filename:name,...dimensions,format:settings.exportFormat,bytes:blob.size,originalWidth,originalHeight})
        result.successCount++
      }catch(error){
        signal?.throwIfAborted()
        fail(photo,error instanceof Error?error.message:'Falha na geração ou verificação da imagem')
      }finally{
        if(img)img.src=''
      }
      await new Promise<void>(resolve=>setTimeout(resolve,0))
    }
    signal?.throwIfAborted()
    if(result.successCount){
      onProgress?.({current:total,total,currentFilename:'Preparando ZIP…',percentage:90,stage:'packaging'})
      const blob=await zip.generateAsync({type:'blob',compression:'STORE'},m=>{
        onProgress?.({current:total,total,currentFilename:'Gerando ZIP…',percentage:90+Math.round(m.percent*.09),stage:'packaging'})
      })
      signal?.throwIfAborted()
      const filename=`lote_alatus_${new Date().toISOString().slice(0,10)}${part?`_parte_${String(part).padStart(2,'0')}`:''}.zip`
      this.download(blob,filename)
      result.archiveBytes=blob.size;result.archiveFilename=filename
    }
    onProgress?.({current:total,total,currentFilename:'Concluído',percentage:100,stage:'done'})
    return result
  }
}
