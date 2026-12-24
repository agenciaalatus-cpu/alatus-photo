import { useRef, useState } from 'react'
import { UploadCloud, Layers, Sparkles, Cpu, Loader2 } from 'lucide-react'
import type { AppSettings } from '../types/photo'
import { AnalysisPreferences } from './AnalysisPreferences'
import { buttonClass, primaryClass } from './WorkspaceToolbar'

interface DashboardProps {
  onFilesSelected:(files:File[])=>Promise<void>
  settings:AppSettings
  onUpdateSettings:(newSettings:Partial<AppSettings>)=>void
  onLoadSamples:()=>Promise<void>
}
export function Dashboard({onFilesSelected,settings,onUpdateSettings,onLoadSamples}:DashboardProps) {
  const input=useRef<HTMLInputElement>(null)
  const [drag,setDrag]=useState(false)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const importFiles=async(files:File[])=>{
    if(loading)return
    setError('')
    const valid=files.filter(f=>/^image\/(jpeg|jpg|png|webp)$/i.test(f.type)||/\.(jpe?g|png|webp)$/i.test(f.name))
    if(!valid.length){setError('Escolha arquivos JPG, PNG ou WebP.');return}
    setLoading(true)
    try{await onFilesSelected(valid)}catch{setError('Não foi possível importar as fotos.')}finally{setLoading(false)}
  }
  const samples=async()=>{if(loading)return;setLoading(true);try{await onLoadSamples()}catch{setError('Não foi possível carregar a demonstração.')}finally{setLoading(false)}}
  return <div className="max-w-[1160px] mx-auto px-4 sm:px-8 py-8 sm:py-14">
    <div className="mb-6">
      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Novo lote</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">Importe as fotografias e escolha o tratamento. Seus arquivos originais são preservados.</p>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-5">
      <section className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 sm:p-6 flex flex-col">
        <h2 className="text-sm font-bold mb-4">Importação</h2>
        <div onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);void importFiles(Array.from(e.dataTransfer.files))}} className={'flex-1 min-h-[240px] flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-6 text-center '+(drag?'border-[#FFC72C] bg-[#FFC72C]/10':'border-[var(--border-highlight)] bg-[var(--bg-app)]')}>
          {loading?<><Loader2 className="w-9 h-9 animate-spin text-[#1A6DC2]"/><p role="status" className="text-sm">Carregando fotografias…</p></>:<>
            <UploadCloud className="w-10 h-10 text-[#1A6DC2]"/>
            <h3 className="font-semibold text-lg">Arraste suas fotos aqui</h3>
            <p className="text-xs text-[var(--text-secondary)]">JPG, JPEG, PNG e WebP</p>
            <button className={primaryClass+' !text-sm !px-5 !py-2.5 mt-1'} onClick={()=>input.current?.click()}>Selecionar fotos</button>
          </>}
          <input ref={input} type="file" multiple accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" hidden onChange={e=>{void importFiles(Array.from(e.target.files??[]));e.target.value=''}}/>
        </div>
        {error&&<p role="alert" className="mt-2 text-xs text-rose-400">{error}</p>}
        <div className="flex justify-between items-center gap-2 mt-4"><p className="text-xs text-[var(--text-secondary)]">Você pode editar antes de iniciar a IA.</p><button disabled={loading} className={buttonClass} onClick={samples}><Layers className="w-4 h-4"/>Carregar demonstração</button></div>
      </section>
      <section className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold">Preparar revelação</h2>
        <div className="grid grid-cols-2 gap-2">
          <button aria-pressed={!settings.analysisOnlyMode} className={buttonClass+' py-2 '+(!settings.analysisOnlyMode?'!border-[#1A6DC2] !bg-[#00509E] !text-white':'')} onClick={()=>onUpdateSettings({autoEditMode:true,analysisOnlyMode:false})}><Sparkles className="w-4 h-4"/>Analisar e editar</button>
          <button aria-pressed={settings.analysisOnlyMode} className={buttonClass+' py-2 '+(settings.analysisOnlyMode?'!border-[#1A6DC2] !bg-[#00509E] !text-white':'')} onClick={()=>onUpdateSettings({autoEditMode:false,analysisOnlyMode:true})}><Cpu className="w-4 h-4"/>Só diagnóstico</button>
        </div>
        <AnalysisPreferences settings={settings} onChange={onUpdateSettings}/>
      </section>
    </div>
  </div>
}
