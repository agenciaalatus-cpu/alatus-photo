import { useEffect, useRef, useState } from 'react'
import { Copy, X } from 'lucide-react'
import type { PhotoItem } from '../types/photo'
import { ADJUSTMENT_GROUPS, type AdjustmentGroup } from '../services/workspaceFlow'
import { buttonClass, primaryClass } from './WorkspaceToolbar'

export function SyncAdjustmentsDialog({source,photos,selection,onClose,onApply}:{
  source:PhotoItem;photos:PhotoItem[];selection:ReadonlySet<string>;onClose:()=>void;onApply:(ids:string[],groups:AdjustmentGroup[])=>void
}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const selected=photos.filter(p=>p.id!==source.id&&selection.has(p.id))
  const all=photos.filter(p=>p.id!==source.id)
  const [scope,setScope]=useState<'selected'|'all'>(selected.length?'selected':'all')
  const [groups,setGroups]=useState<AdjustmentGroup[]>(['color'])
  const targets=scope==='selected'?selected:all
  useEffect(()=>{const el=dialog.current;el?.showModal();return()=>{if(el?.open)el.close()}},[])
  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();onClose()}} aria-labelledby="sync-title" className="fixed inset-0 m-auto max-w-[calc(100%-2rem)] w-[440px] max-h-[90dvh] overflow-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-0 backdrop:bg-black/65 shadow-2xl">
    <div className="p-5 space-y-5">
      <div className="flex items-start justify-between gap-2"><div><h2 id="sync-title" className="text-base font-bold flex items-center gap-2"><Copy className="w-4 h-4 text-[#FFC72C]"/>Sincronizar ajustes</h2><p className="text-xs text-[var(--text-secondary)] truncate max-w-[300px] mt-1">Origem: {source.filename}</p></div><button onClick={onClose} aria-label="Fechar" className={buttonClass}><X className="w-4 h-4"/></button></div>
      <fieldset className="space-y-2"><legend className="text-xs font-semibold mb-2">Aplicar em</legend>
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={scope==='selected'} disabled={!selected.length} onChange={()=>setScope('selected')} name="scope"/>Fotos selecionadas ({selected.length})</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={scope==='all'} onChange={()=>setScope('all')} name="scope"/>Todas as outras fotos ({all.length})</label>
      </fieldset>
      <fieldset className="space-y-2"><legend className="text-xs font-semibold mb-2">Copiar somente</legend>
        {Object.entries(ADJUSTMENT_GROUPS).map(([key,group])=><label key={key} className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--border-color)] text-xs"><input type="checkbox" checked={groups.includes(key as AdjustmentGroup)} onChange={e=>setGroups(prev=>e.target.checked?[...prev,key as AdjustmentGroup]:prev.filter(g=>g!==key))}/>{group.label}</label>)}
      </fieldset>
      <p className="text-xs text-[var(--text-secondary)]">Os grupos desmarcados, originais e diagnósticos individuais permanecem intactos. Máscaras regionais ficam na foto de origem; máscaras tonais e de cor substituem apenas as máscaras tonais e de cor do destino (até o limite de camadas). Você pode desfazer a sincronização.</p>
      <div className="flex justify-end gap-2"><button className={buttonClass} onClick={onClose}>Cancelar</button><button className={primaryClass} disabled={!targets.length||!groups.length} onClick={()=>{onApply(targets.map(p=>p.id),groups);onClose()}}>Aplicar a {targets.length} foto{targets.length===1?'':'s'}</button></div>
    </div>
  </dialog>
}
