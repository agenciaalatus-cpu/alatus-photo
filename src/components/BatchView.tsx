import { useRef, useEffect, useState } from 'react'
import { Search, Image as ImageIcon, Check, Flag, Trash2, Download, Pencil, RotateCw, X } from 'lucide-react'
import type { PhotoItem } from '../types/photo'
import { filterBatch, DEFAULT_FILTER, getReview, isReady, type BatchFilter } from '../services/workspaceFlow'
import { WorkspaceToolbar, type WorkspaceActions, buttonClass } from './WorkspaceToolbar'
import { PhotoStatus, ReviewMarkBadge, AnalysisOrigin } from './PhotoStatus'

interface BatchViewProps extends WorkspaceActions {
  filter: BatchFilter
  onFilterChange:(filter:BatchFilter)=>void
  onSelectPhoto:(photo:PhotoItem)=>void
  onRetryPhoto:(id:string)=>void
  onRemovePhoto:(id:string)=>void
  onExportSinglePhoto:(photo:PhotoItem)=>void
}
const selectClass='min-h-9 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]'
export function BatchView(props:BatchViewProps) {
  const {photos,selection,filter,onFilterChange,isProcessing}=props
  const visible=filterBatch(photos,selection,filter)
  const howMany=visible.filter(p=>selection.has(p.id)).length
  const allVisible=visible.length>0 && howMany===visible.length
  const toggle=useRef<HTMLInputElement>(null)
  const [showOriginal,setShowOriginal]=useState(false)
  useEffect(()=>{if(toggle.current)toggle.current.indeterminate=howMany>0&&!allVisible},[howMany,allVisible])
  const update=(patch:Partial<BatchFilter>)=>onFilterChange({...filter,...patch})
  return <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
    <WorkspaceToolbar {...props}/>
    <div className="shrink-0 bg-[var(--bg-surface)] border-b border-[var(--border-color)] px-3 sm:px-5 py-3 space-y-2">
      <div className="flex flex-wrap gap-2 items-center">
        <label className="relative flex-1 min-w-[155px] max-w-[300px]"><Search className="absolute top-2.5 left-2.5 w-4 h-4 text-[var(--text-secondary)]"/><input value={filter.search} onChange={e=>update({search:e.target.value})} placeholder="Buscar nome da foto" aria-label="Buscar nome da foto" className={selectClass+' w-full pl-8'}/></label>
        <select aria-label="Filtrar status" className={selectClass} value={filter.status} onChange={e=>update({status:e.target.value as BatchFilter['status']})}><option value="all">Todos os status</option><option value="ready">Prontas</option><option value="waiting">Na fila</option><option value="error">Falha</option><option value="active">Processando</option></select>
        <select aria-label="Filtrar revisão" className={selectClass} value={filter.review} onChange={e=>update({review:e.target.value as BatchFilter['review']})}><option value="all">Todas as marcas</option><option value="approved">Aprovadas</option><option value="review">Para revisar</option><option value="none">Sem marca</option></select>
        <select aria-label="Ordenar fotos" className={selectClass} value={filter.sort} onChange={e=>update({sort:e.target.value as BatchFilter['sort']})}><option value="import">Ordem de importação</option><option value="name">Nome</option><option value="size">Maior arquivo</option></select>
        <button className={buttonClass} onClick={()=>setShowOriginal(v=>!v)} aria-pressed={showOriginal}><ImageIcon className="w-4 h-4"/>{showOriginal?'Originais':'Editadas'}</button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex gap-2 items-center cursor-pointer"><input ref={toggle} type="checkbox" checked={allVisible} disabled={!visible.length} onChange={e=>props.onToggleSelection(visible.map(p=>p.id),e.target.checked)}/>Selecionar visíveis</label>
        <label className="flex gap-2 items-center cursor-pointer"><input type="checkbox" checked={filter.onlySelected} onChange={e=>update({onlySelected:e.target.checked})}/>Só selecionadas</label>
        <span className="text-[var(--text-secondary)]">{visible.length} de {photos.length} fotos · {selection.size} selecionadas{selection.size>howMany?' (inclui ocultas)':''}</span>
        <button className="ml-auto text-[var(--text-secondary)] inline-flex gap-1 items-center hover:underline" onClick={()=>onFilterChange({...DEFAULT_FILTER})}><X className="w-3.5 h-3.5"/>Limpar filtros</button>
      </div>
    </div>
    <div className="flex-1 overflow-y-auto min-h-0 px-3 sm:px-5 py-4">
      {!visible.length?<div className="flex flex-col items-center justify-center min-h-52 text-sm text-[var(--text-secondary)] gap-3"><Search className="w-8 h-8 opacity-50"/><p>Nenhuma foto corresponde aos filtros.</p><button className={buttonClass} onClick={()=>onFilterChange({...DEFAULT_FILTER})}>Limpar filtros</button></div>:
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
        {visible.map(p=><article key={p.id} className={'min-w-0 rounded-xl overflow-hidden bg-[var(--bg-surface)] border '+(selection.has(p.id)?'border-[#FFC72C] ring-1 ring-[#FFC72C]/30':'border-[var(--border-color)]')}>
          <div className="relative aspect-[4/3] bg-[#10151c]">
            <button className="absolute inset-0 w-full h-full" onClick={()=>props.onSelectPhoto(p)} title={'Abrir '+p.filename} aria-label={'Abrir '+p.filename}><img src={showOriginal?p.originalUrl:p.editedUrl||p.originalUrl} loading="lazy" decoding="async" alt={p.filename} className="w-full h-full object-contain"/></button>
            <label className="absolute top-2 left-2 bg-black/75 rounded-md p-1.5 flex"><input type="checkbox" aria-label={'Selecionar '+p.filename} checked={selection.has(p.id)} onChange={e=>props.onToggleSelection([p.id],e.target.checked)}/></label>
            {(p.status==='analyzing'||p.status==='editing')&&<div className="absolute bottom-0 inset-x-0 bg-black/70 p-2 text-[10px] text-white"><span>{p.statusMessage}</span><div className="h-1 bg-white/25 mt-1 rounded"><div className="h-full bg-[#FFC72C] rounded" style={{width:p.progress+'%'}}/></div></div>}
          </div>
          <div className="p-3 space-y-2">
            <div className="min-w-0"><h3 className="text-xs font-semibold truncate" title={p.filename}>{p.filename}</h3><p className="text-[11px] text-[var(--text-secondary)]">{p.originalWidth} × {p.originalHeight} · {(p.fileSize/1024/1024).toFixed(1)} MB</p></div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><PhotoStatus photo={p}/><AnalysisOrigin photo={p}/><ReviewMarkBadge photo={p}/></div>
            {p.status==='error'&&<p className="text-[11px] text-rose-400 truncate" title={p.errorMessage}>{p.errorMessage}</p>}
            <div className="flex gap-1.5 items-center border-t border-[var(--border-color)] pt-2">
              <button className={buttonClass+' mr-auto !min-h-8'} onClick={()=>props.onSelectPhoto(p)}><Pencil className="w-3.5 h-3.5"/>Editar</button>
              {p.status==='error'&&<button className={buttonClass+' !min-h-8 !px-2'} disabled={isProcessing} aria-label={'Reanalisar '+p.filename} onClick={()=>props.onRetryPhoto(p.id)}><RotateCw className="w-3.5 h-3.5"/></button>}
              <button className={buttonClass+' !min-h-8 !px-2'} disabled={isProcessing} title="Aprovar" aria-label={'Aprovar '+p.filename} aria-pressed={getReview(p)==='approved'} onClick={()=>props.onReview([p.id],getReview(p)==='approved'?'none':'approved')}><Check className={'w-3.5 h-3.5 '+(getReview(p)==='approved'?'text-emerald-500':'')}/></button>
              <button className={buttonClass+' !min-h-8 !px-2'} disabled={isProcessing} title="Revisar" aria-label={'Revisar '+p.filename} aria-pressed={getReview(p)==='review'} onClick={()=>props.onReview([p.id],getReview(p)==='review'?'none':'review')}><Flag className={'w-3.5 h-3.5 '+(getReview(p)==='review'?'text-amber-500':'')}/></button>
              <button className={buttonClass+' !min-h-8 !px-2'} disabled={isProcessing||!isReady(p)} title="Exportar" aria-label={'Exportar '+p.filename} onClick={()=>props.onExportSinglePhoto(p)}><Download className="w-3.5 h-3.5"/></button>
              <button className={buttonClass+' !min-h-8 !px-2'} disabled={isProcessing} title="Remover do lote" aria-label={'Remover '+p.filename} onClick={()=>props.onRemovePhoto(p.id)}><Trash2 className="w-3.5 h-3.5"/></button>
            </div>
          </div>
        </article>)}
      </div>}
    </div>
  </div>
}
