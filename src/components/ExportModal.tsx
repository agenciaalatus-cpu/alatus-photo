import { useRef, useState } from 'react'
import { X, Download, CheckCircle2, AlertCircle, Loader2, RotateCw } from 'lucide-react'
import type { PhotoItem, AppSettings } from '../types/photo'
import { isReady } from '../services/workspaceFlow'
import { ExportService, type ExportProgress, type ExportResult } from '../services/exportService'

interface ExportModalProps {
  isOpen:boolean; onClose:()=>void; photos:PhotoItem[]; settings:AppSettings
  onUpdateSettings:(newSettings:Partial<AppSettings>)=>void; scopeLabel:string
}
const button='px-3 py-2.5 rounded-lg text-xs font-semibold border border-[var(--border-color)] hover:bg-[var(--bg-elevated)] disabled:opacity-40'
const primary='px-4 py-2.5 rounded-lg bg-[#00509E] hover:bg-[#1A6DC2] text-white text-xs font-bold flex items-center gap-2 disabled:opacity-40'
const field='w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2.5 text-sm'
const mb=(n:number)=> (n/1024/1024).toLocaleString('pt-BR',{maximumFractionDigits:2})+' MiB'

export function ExportModal({isOpen,onClose,photos,settings,onUpdateSettings,scopeLabel}:ExportModalProps){
  const eligible=photos.filter(isReady)
  const [format,setFormat]=useState(settings.exportFormat||'image/jpeg')
  const [quality,setQuality]=useState(settings.exportQuality||90)
  const [suffix,setSuffix]=useState(settings.exportSuffix??'_AI')
  const [packageSize,setPackageSize]=useState(eligible.length>50?25:0)
  const [attempted,setAttempted]=useState(new Set<string>())
  const [exported,setExported]=useState(new Set<string>())
  const [sequence,setSequence]=useState(0)
  const [progress,setProgress]=useState<ExportProgress|null>(null)
  const [result,setResult]=useState<ExportResult|null>(null)
  const [working,setWorking]=useState(false)
  const [cancelled,setCancelled]=useState(false)
  const [cancelling,setCancelling]=useState(false)
  const controller=useRef<AbortController|null>(null)
  if(!isOpen)return null
  const waiting=eligible.filter(p=>!attempted.has(p.id))
  const failed=eligible.filter(p=>attempted.has(p.id)&&!exported.has(p.id))
  const portion=(items:PhotoItem[])=>items.slice(0,packageSize||items.length)
  async function start(items:PhotoItem[]){
    if(!items.length||controller.current)return
    const abort=new AbortController()
    controller.current=abort
    setWorking(true);setCancelled(false);setCancelling(false);setResult(null)
    setProgress({current:0,total:items.length,currentFilename:'',percentage:0})
    const options={exportFormat:format,exportQuality:quality,exportSuffix:suffix}
    let outcome:ExportResult
    try{
      onUpdateSettings(options)
      outcome=await ExportService.exportBatchToZip(items,{...settings,...options},setProgress,{signal:abort.signal,part:sequence+1})
    }catch(error){
      if(abort.signal.aborted){setCancelled(true);return}
      outcome={total:items.length,successCount:0,failureCount:items.length,failedFiles:items.map(p=>({photoId:p.id,filename:p.filename,reason:error instanceof Error?error.message:'Falha ao gerar ZIP'}))}
    }finally{controller.current=null;setWorking(false);setCancelling(false)}
    setResult(outcome)
    setSequence(n=>n+1)
    setAttempted(prev=>new Set([...prev,...items.map(p=>p.id)]))
    setExported(prev=>new Set([...prev,...(outcome.verifiedFiles??[]).map(f=>f.photoId)]))
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={()=>{if(!working)onClose()}}>
    <section role="dialog" aria-modal="true" aria-label="Exportação de fotos" className="w-full max-w-xl bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden" onClick={e=>e.stopPropagation()}>
      <header className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-color)]">
        <div><h2 className="font-bold text-base">Exportar · {scopeLabel}</h2><p className="text-xs text-[var(--text-secondary)]">Resolução original, verificação do arquivo e ZIP</p></div>
        <button aria-label="Fechar exportação" className={button} disabled={working} onClick={onClose}><X size={18}/></button>
      </header>
      <div className="overflow-y-auto p-5 space-y-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {[[exported.size,'Incluídas em ZIP'],[waiting.length,'A exportar'],[failed.length,'Com falhas']].map(([n,label])=><div key={label} className="rounded-xl bg-[var(--bg-elevated)] p-3 border border-[var(--border-color)]"><div className="text-xl font-bold tabular-nums">{n}</div><div className="text-[10px] text-[var(--text-secondary)]">{label}</div></div>)}
        </div>
        {photos.length>eligible.length&&<p className="text-xs text-[var(--text-secondary)]">{photos.length-eligible.length} fotos ainda não estão prontas e não serão incluídas.</p>}
        {working&&progress?<div className="py-5 space-y-3" role="status">
          <div className="flex items-center gap-2 font-semibold text-sm"><Loader2 className="animate-spin text-[#FFC72C]" size={18}/>{cancelling?'Cancelando…':progress.stage==='packaging'?'Gerando arquivo ZIP…':'Renderizando em resolução original…'}</div>
          <p className="truncate text-xs text-[var(--text-secondary)]">{progress.currentFilename}</p>
          <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden"><div className="h-full bg-amber-400 transition-all" style={{width:progress.percentage+'%'}}/></div>
          <p className="text-xs tabular-nums text-[var(--text-secondary)]">{progress.current}/{progress.total} · {progress.percentage}%</p>
        </div>:<>
          {cancelled&&<p className="text-xs border border-amber-500/30 rounded-lg p-3 text-amber-400">Parte cancelada antes de solicitar o download. Você pode tentar novamente; as partes anteriores não mudam.</p>}
          {result&&<div className="space-y-2">
            {result.successCount>0&&<p className="flex gap-2 items-start text-xs border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 rounded-lg p-3"><CheckCircle2 size={18} className="shrink-0"/><span>{result.successCount} arquivos com formato e dimensões verificados. Download de <b>{result.archiveFilename}</b> solicitado ({mb(result.archiveBytes??0)}). Confira a pasta de downloads.</span></p>}
            {!!result.verifiedFiles?.length&&<details className="text-xs border border-[var(--border-color)] rounded-lg p-3"><summary className="cursor-pointer font-semibold">Detalhes dos arquivos verificados</summary><div className="max-h-40 overflow-auto mt-2 divide-y divide-[var(--border-color)]">{result.verifiedFiles.map(f=><div key={f.photoId} className="py-2 flex justify-between gap-2"><span className="truncate" title={f.filename}>{f.filename}</span><span className="shrink-0 text-[var(--text-secondary)]">{f.width} × {f.height} · {mb(f.bytes)}</span></div>)}</div></details>}
            {result.failureCount>0&&<div className="text-xs rounded-lg border border-rose-500/30 p-3 space-y-2"><p className="flex items-center gap-2 font-bold text-rose-400"><AlertCircle size={16}/>{result.failureCount} não incluídas nesta parte</p><div className="max-h-36 overflow-auto space-y-2">{result.failedFiles.map(f=><div key={f.photoId}><b>{f.filename}</b><p className="text-[var(--text-secondary)]">{f.reason}</p></div>)}</div></div>}
          </div>}
          {(waiting.length>0||failed.length>0)&&<div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold space-y-1">Formato<select className={field} value={format} disabled={exported.size>0} onChange={e=>setFormat(e.target.value as AppSettings['exportFormat'])}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label>
            <label className="text-xs font-semibold space-y-1">Qualidade<select className={field} value={quality} disabled={format==='image/png'||exported.size>0} onChange={e=>setQuality(Number(e.target.value) as AppSettings['exportQuality'])}><option value={80}>80% · leve</option><option value={90}>90% · alta</option><option value={100}>100% · máxima</option></select></label>
            <label className="text-xs font-semibold space-y-1">Sufixo<input className={field} value={suffix} maxLength={60} disabled={exported.size>0} onChange={e=>setSuffix(e.target.value)} /></label>
            <label className="text-xs font-semibold space-y-1">Fotos por parte<select className={field} value={packageSize} onChange={e=>setPackageSize(Number(e.target.value))}><option value={0}>Todas (até limite)</option><option value={10}>10 por ZIP</option><option value={25}>25 por ZIP</option><option value={50}>50 por ZIP</option></select></label>
          </div>}
          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">A exportação não altera seus originais. Rotação pode mudar as dimensões. JPEG/WebP usam compressão com perdas; PNG preserva os pixels renderizados. Os arquivos são renderizados pelo navegador, sem preservar EXIF/ICC originais. Cada ZIP limita os arquivos a 256 MiB para proteger a memória.</p>
        </>}
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 p-4 border-t border-[var(--border-color)]">
        {working?<button className={button} disabled={cancelling} onClick={()=>{setCancelling(true);controller.current?.abort()}}>{cancelling?'Cancelando…':'Cancelar esta parte'}</button>:<>
          <button className={button} onClick={onClose}>{waiting.length||failed.length?'Fechar':'Concluir'}</button>
          {!!failed.length&&<button className={button+' flex items-center gap-2'} onClick={()=>void start(portion(failed))}><RotateCw size={14}/> Tentar {portion(failed).length} novamente</button>}
          {!!waiting.length&&<button className={primary} onClick={()=>void start(portion(waiting))}><Download size={16}/>{sequence?'Exportar próxima parte':'Exportar ZIP'} ({portion(waiting).length})</button>}
        </>}
      </footer>
    </section>
  </div>
}
