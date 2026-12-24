import { DEFAULT_ADJUSTMENTS, type PhotoAdjustments } from '../types/photo.ts'

import { processCanvasBands } from './canvasBands.ts'
import { hasPixelAdjustments, outputDimensions, verifyEncodedImage } from './exportIntegrity.ts'

/** Shared, non-destructive rendering path for previews and full-size exports. */
export class ImageEditingService {
  /**
   * Applies all photographic adjustments non-destructively onto a target canvas.
   */
  public static renderToCanvas(
    sourceImg: HTMLImageElement | HTMLCanvasElement,
    targetCanvas: HTMLCanvasElement,
    adjustments: PhotoAdjustments = DEFAULT_ADJUSTMENTS,
    options: {
      maxDimension?: number
      drawSourceOnly?: boolean
    } = {}
  ): void {
    const ctx = targetCanvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Não foi possível inicializar o editor de imagem')

    const srcWidth = ('naturalWidth' in sourceImg ? sourceImg.naturalWidth : sourceImg.width) || 0
    const srcHeight = ('naturalHeight' in sourceImg ? sourceImg.naturalHeight : sourceImg.height) || 0

    if (!srcWidth || !srcHeight) throw new Error('Imagem ainda não carregada ou inválida')

    let targetWidth = srcWidth
    let targetHeight = srcHeight

    if (options.maxDimension && (srcWidth > options.maxDimension || srcHeight > options.maxDimension)) {
      const ratio = Math.min(options.maxDimension / srcWidth, options.maxDimension / srcHeight)
      targetWidth = Math.max(1, Math.round(srcWidth * ratio))
      targetHeight = Math.max(1, Math.round(srcHeight * ratio))
    }

    const rotation = (Number.isFinite(adjustments.rotation) ? adjustments.rotation ?? 0 : 0) * (Math.PI / 180)
    const isRotated = Math.abs(adjustments.rotation || 0) > 0.01

    if (isRotated) {
      const dimensions=outputDimensions(targetWidth,targetHeight,adjustments.rotation)
      targetCanvas.width=dimensions.width
      targetCanvas.height=dimensions.height

      ctx.imageSmoothingQuality = 'high'
      ctx.save()
      ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height)
      ctx.translate(targetCanvas.width / 2, targetCanvas.height / 2)
      ctx.rotate(rotation)
      ctx.drawImage(sourceImg, -targetWidth / 2, -targetHeight / 2, targetWidth, targetHeight)
      ctx.restore()
    } else {
      targetCanvas.width = targetWidth
      targetCanvas.height = targetHeight
      ctx.imageSmoothingQuality = 'high'
      ctx.clearRect(0, 0, targetWidth, targetHeight)
      ctx.drawImage(sourceImg, 0, 0, targetWidth, targetHeight)
    }

    if (options.drawSourceOnly || !hasPixelAdjustments(adjustments)) return
    for (const _progress of processCanvasBands(ctx,targetCanvas.width,targetCanvas.height,adjustments,undefined,{sourceWidth:targetWidth,sourceHeight:targetHeight,rotation:isRotated?adjustments.rotation:0})) { /* synchronous previews */ }
  }

  /**
   * Renders image to an offscreen canvas and returns an image Blob with specified format and quality.
   */
  public static async exportProcessedImage(
    sourceImg: HTMLImageElement,
    adjustments: PhotoAdjustments,
    format: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg',
    quality: number = 0.9,
    options: { signal?: AbortSignal; onProgress?: (fraction:number)=>void } = {}
  ): Promise<Blob> {
    const canvas = document.createElement('canvas')
    const { signal, onProgress } = options
    const expected=outputDimensions(sourceImg.naturalWidth||sourceImg.width,sourceImg.naturalHeight||sourceImg.height,adjustments.rotation)
    try {
      signal?.throwIfAborted()
      this.renderToCanvas(sourceImg, canvas, adjustments, {drawSourceOnly:true})
      if(canvas.width!==expected.width||canvas.height!==expected.height)throw new Error('A resolução de saída não corresponde ao original e à rotação.')
      if(hasPixelAdjustments(adjustments)){
        const ctx=canvas.getContext('2d',{willReadFrequently:true})
        if(!ctx)throw new Error('Canvas indisponível na exportação.')
        for(const fraction of processCanvasBands(ctx,canvas.width,canvas.height,adjustments,undefined,{sourceWidth:sourceImg.naturalWidth||sourceImg.width,sourceHeight:sourceImg.naturalHeight||sourceImg.height,rotation:Math.abs(adjustments.rotation||0)>.01?adjustments.rotation:0})){
          onProgress?.(fraction*.82)
          // Let rendering, progress and cancellation run between bands.
          await new Promise<void>(resolve=>setTimeout(resolve,0))
          signal?.throwIfAborted()
        }
      }
      onProgress?.(.86)
      signal?.throwIfAborted()
      const blob=await new Promise<Blob>((resolve,reject)=>{
        canvas.toBlob(value=>value?resolve(value):reject(new Error('Não foi possível codificar a fotografia. A resolução pode exceder o limite do navegador.')),format,quality)
      })
      signal?.throwIfAborted()
      onProgress?.(.94)
      await verifyEncodedImage(blob,format,expected)
      signal?.throwIfAborted()
      onProgress?.(1)
      return blob
    } finally {
      // Release full-resolution backing store as soon as possible.
      canvas.width=0;canvas.height=0
    }
  }

  /**
   * Generates a fast preview data URL
   */
  public static generatePreviewUrl(
    sourceImg: HTMLImageElement,
    adjustments: PhotoAdjustments,
    maxDimension: number = 720
  ): string {
    const canvas = document.createElement('canvas')
    this.renderToCanvas(sourceImg, canvas, adjustments, { maxDimension })
    return canvas.toDataURL('image/jpeg', 0.85)
  }
}
