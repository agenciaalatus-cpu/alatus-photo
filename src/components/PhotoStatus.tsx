import { Check, Circle, AlertCircle, Loader2, Flag, Sparkles, Cpu } from 'lucide-react'
import type { PhotoItem } from '../types/photo'
import { getReview, isReady } from '../services/workspaceFlow'

export function PhotoStatus({photo,compact=false}:{photo:PhotoItem;compact?:boolean}) {
  const status=photo.status
  const active=status==='analyzing'||status==='editing'
  const ready=isReady(photo)
  const Icon=active?Loader2:status==='error'?AlertCircle:ready?Check:Circle
  const text=active?(status==='analyzing'?'Analisando':'Editando'):status==='error'?'Falha':status==='completed'?'Analisada':ready?'Manual':'Na fila'
  return <span className={'inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap '+(active?'text-sky-400':status==='error'?'text-rose-400':ready?'text-emerald-500':'text-[var(--text-secondary)]')} title={photo.errorMessage||photo.statusMessage||text}><Icon className={'w-3.5 h-3.5 '+(active?'animate-spin':'')}/>{!compact&&text}</span>
}
export function ReviewMarkBadge({photo}:{photo:PhotoItem}) {
  const mark=getReview(photo)
  if(mark==='none') return null
  return <span title={mark==='approved'?'Aprovada':'Para revisar'} className={'inline-flex items-center gap-1 text-[11px] font-semibold '+(mark==='approved'?'text-emerald-500':'text-amber-500')}>{mark==='approved'?<Check className="w-3.5 h-3.5"/>:<Flag className="w-3.5 h-3.5"/>}{mark==='approved'?'Aprovada':'Revisar'}</span>
}
export function AnalysisOrigin({photo}:{photo:PhotoItem}) {
  if(!photo.analysis) return photo.manualEdited||photo.lastUpdated ? <span className="text-[11px] text-[var(--text-secondary)]">Manual</span> : null
  return <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">{photo.analysis.simulated?<Cpu className="w-3.5 h-3.5 text-amber-500"/>:<Sparkles className="w-3.5 h-3.5 text-sky-400"/>}{photo.analysis.simulated?'Motor local':'Gemini'}{photo.manualEdited?' + ajustes':''}</span>
}
