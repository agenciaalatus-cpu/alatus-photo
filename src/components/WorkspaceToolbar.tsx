import { useRef } from 'react'
import { UploadCloud, Sparkles, Pause, Download, Layers, Save, Trash2, MoreHorizontal, SlidersHorizontal, Check, Flag, X } from 'lucide-react'
import type { AppSettings, PhotoItem, ReviewMark } from '../types/photo'
import { getPhotoProfile } from '../../shared/photoProfiles.js'
import { isReady, isPending } from '../services/workspaceFlow'

export interface WorkspaceActions {
  photos: PhotoItem[]
  selection: ReadonlySet<string>
  isProcessing: boolean
  settings: AppSettings
  onToggleSelection: (ids: string[], checked: boolean) => void
  onClearSelection: () => void
  onReview: (ids: string[], mark: ReviewMark) => void
  onStartProcessing: (ids?: string[]) => void
  onCancelProcessing: () => void
  onOpenExport: (ids?: string[]) => void
  onOpenAnalysisSettings: () => void
  onAddMorePhotos: (files: File[]) => void
  onOpenDuplicateModal: () => void
  onSaveSession: () => void
  onClearBatch: () => void
  isSaving: boolean
}

export const buttonClass = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--color-primary-light)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors'
export const primaryClass = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[#00509E] hover:bg-[#1A6DC2] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors'

export function WorkspaceToolbar(props: WorkspaceActions) {
  const input = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDetailsElement>(null)
  const selected = props.photos.filter(p=>props.selection.has(p.id))
  const hasSelection = selected.length>0
  const scope = hasSelection ? selected : props.photos
  const pending = scope.filter(isPending)
  const ready = scope.filter(isReady)
  const completed = props.photos.filter(p=>p.status==='completed').length
  const scopeIds = hasSelection ? selected.map(p=>p.id) : undefined
  const closeMenu = () => { if(menu.current) menu.current.open=false }
  return <div className="shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-surface)]">
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2">
      <div className="min-w-0 flex flex-wrap items-center gap-2">
        <div className="flex flex-col min-w-0 mr-1">
          <span className="text-sm font-bold text-[var(--text-primary)]">Lote atual <span className="font-mono text-xs font-medium text-[var(--text-secondary)]">{props.photos.length}</span></span>
          <span className="text-[11px] text-[var(--text-secondary)]">{completed} analisadas · {props.photos.filter(isReady).length} prontas</span>
        </div>
        <button className={buttonClass} onClick={()=>input.current?.click()} disabled={props.isProcessing||props.isSaving} title="Adicionar fotos"><UploadCloud className="w-4 h-4"/><span className="hidden sm:inline">Adicionar</span></button>
        <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" hidden onChange={e=>{if(e.target.files?.length) props.onAddMorePhotos(Array.from(e.target.files));e.target.value=''}}/>
        <button className={buttonClass+' max-w-[200px]'} onClick={props.onOpenAnalysisSettings} disabled={props.isProcessing} title="Perfil, intensidade e harmonização"><SlidersHorizontal className="w-4 h-4 shrink-0"/><span className="truncate">{getPhotoProfile(props.settings.styleProfile).name} · {props.settings.autoEditStrength}%</span></button>
      </div>
      <div className="flex items-center flex-wrap gap-2">
        {props.isProcessing ? <button className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-rose-700 hover:bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white" onClick={props.onCancelProcessing}><Pause className="w-4 h-4"/>Pausar</button> :
          <button className={primaryClass} disabled={!pending.length||props.isSaving} onClick={()=>props.onStartProcessing(hasSelection ? pending.map(p=>p.id) : undefined)} title={hasSelection?'Analisar apenas fotos selecionadas pendentes':'Analisar todas as fotos pendentes'}><Sparkles className="w-4 h-4"/>{hasSelection?'Analisar seleção':'Analisar lote'} ({pending.length})</button>}
        <button className={buttonClass} disabled={props.isProcessing||!ready.length} onClick={()=>props.onOpenExport(scopeIds)}><Download className="w-4 h-4"/>{hasSelection?'Exportar seleção':'Exportar lote'} ({ready.length})</button>
        <details ref={menu} className="relative">
          <summary className={buttonClass+' cursor-pointer list-none'} aria-label="Mais ações" title="Mais ações"><MoreHorizontal className="w-4 h-4"/></summary>
          <div className="absolute right-0 mt-1 w-52 rounded-xl p-1.5 bg-[var(--bg-surface)] border border-[var(--border-color)] shadow-xl z-40 text-xs">
            <button className="flex w-full items-center gap-2 p-2 rounded-lg hover:bg-[var(--bg-elevated)] disabled:opacity-40 text-left" disabled={props.isProcessing||props.isSaving} onClick={()=>{closeMenu();props.onSaveSession()}}><Save className="w-4 h-4"/>{props.isSaving?'Salvando…':'Salvar sessão'}</button>
            <button className="flex w-full items-center gap-2 p-2 rounded-lg hover:bg-[var(--bg-elevated)] disabled:opacity-40 text-left" disabled={props.isProcessing||props.photos.length<2} onClick={()=>{closeMenu();props.onOpenDuplicateModal()}}><Layers className="w-4 h-4"/>Revisar duplicadas</button>
            <button className="flex w-full items-center gap-2 p-2 rounded-lg hover:bg-[var(--bg-elevated)] disabled:opacity-40 text-left text-rose-400" disabled={props.isProcessing||props.isSaving} onClick={()=>{closeMenu();props.onClearBatch()}}><Trash2 className="w-4 h-4"/>Limpar lote</button>
          </div>
        </details>
      </div>
    </div>
    {hasSelection && <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-color)] bg-[var(--bg-subtle)] px-3 sm:px-4 py-1.5">
      <b className="text-xs text-[var(--text-primary)] mr-1">{selected.length} selecionada{selected.length===1?'':'s'}</b>
      <button disabled={props.isProcessing} onClick={()=>props.onReview(selected.map(p=>p.id),'approved')} className={buttonClass}><Check className="w-3.5 h-3.5 text-emerald-500"/>Aprovar</button>
      <button disabled={props.isProcessing} onClick={()=>props.onReview(selected.map(p=>p.id),'review')} className={buttonClass}><Flag className="w-3.5 h-3.5 text-amber-500"/>Revisar</button>
      <button disabled={props.isProcessing} onClick={()=>props.onReview(selected.map(p=>p.id),'none')} className={buttonClass}>Limpar marcas</button>
      <button onClick={props.onClearSelection} className="ml-auto inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><X className="w-4 h-4"/>Desmarcar</button>
    </div>}
  </div>
}
