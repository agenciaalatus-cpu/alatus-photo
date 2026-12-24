import { useId } from 'react'
import { Eye, EyeOff, Plus, Trash2, LocateFixed, Sparkles, RotateCcw } from 'lucide-react'
import type { LocalControl, LocalMask, MaskKind, MaskRegion } from '../types/photo'
import { createMask, LOCAL_CONTROLS, MASK_NAMES, MAX_MASKS, MAX_REGIONS } from '../services/localMasks'
import { buttonClass, primaryClass } from './WorkspaceToolbar'

const selectClass='w-full bg-[var(--bg-app)] border border-[var(--border-color)] rounded-lg px-3 py-2.5 text-sm'
const iconClass='w-4 h-4'
const fmt=(v:number,unit='')=>(Number.isInteger(v)?String(v):v.toFixed(2).replace('.',','))+(unit?' '+unit:'')
function Range({label,value,min,max,step=1,unit='',disabled,onChange}:{label:string;value:number;min:number;max:number;step?:number;unit?:string;disabled:boolean;onChange:(v:number)=>void}){
  const id=useId()
  return <div className="min-w-0 space-y-2"><div className="flex items-center justify-between gap-2"><label htmlFor={id} className="text-sm font-medium">{label}</label><output htmlFor={id} className="shrink-0 text-sm rounded-md bg-[var(--bg-app)] border border-[var(--border-color)] px-2 py-1.5 text-[var(--text-primary)] font-mono">{fmt(value,unit)}</output></div><input id={id} className="w-full studio-range" type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={e=>onChange(Number(e.target.value))}/></div>
}
type Props={
  masks:LocalMask[]; suggestions:LocalMask[];tonalSuggestions:LocalMask[];active?:LocalMask;regionIndex:number;shown:boolean;busy:boolean;positioning:boolean
  onSelect:(id:string)=>void;onRegion:(index:number)=>void;onShow:(value:boolean)=>void;onPosition:()=>void
  onChange:(masks:LocalMask[],mergeKey?:string)=>void
}
export function MaskPanel({masks,suggestions,tonalSuggestions,active,regionIndex,shown,busy,positioning,onSelect,onRegion,onShow,onPosition,onChange}:Props){
  const availableTonal=tonalSuggestions.filter(s=>!masks.some(m=>m.id===s.id))
  const available=suggestions.filter(s=>!masks.some(m=>m.id===s.id))
  const update=(patch:Partial<LocalMask>,key?:string)=>{if(active)onChange(masks.map(m=>m.id===active.id?{...m,...patch}:m),key&&active.id+':'+key)}
  const selectedRegion=active?.regions[Math.min(regionIndex,active.regions.length-1)]
  const updateRegion=(key:keyof MaskRegion,value:number)=>{if(active&&selectedRegion)update({regions:active.regions.map((r,i)=>i===Math.min(regionIndex,active.regions.length-1)?{...r,[key]:value}:r)},'region-'+regionIndex+'-'+key)}
  const add=(kind:MaskKind)=>{if(masks.length>=MAX_MASKS)return;const mask=createMask(kind,crypto.randomUUID());onChange([...masks,mask]);onSelect(mask.id);onRegion(0);onShow(true)}
  const accept=(candidates:LocalMask[])=>{const next=candidates.slice(0,MAX_MASKS-masks.length);if(next.length){onChange([...masks,...next]);onSelect(next[0].id);onRegion(0);onShow(true)}}
  return <div className="space-y-4">
    <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Máscaras locais</h3><span className="text-[10px] text-[var(--text-secondary)]">{masks.length}/{MAX_MASKS}</span></div>
    <div className="grid grid-cols-2 gap-2">
      {(Object.keys(MASK_NAMES) as MaskKind[]).map(kind=><button key={kind} type="button" className={buttonClass+' justify-start !px-3 !py-2.5 !text-sm'} disabled={busy||masks.length>=MAX_MASKS} onClick={()=>add(kind)}><Plus className="w-3.5 h-3.5"/>{MASK_NAMES[kind]}</button>)}
    </div>
    {suggestions.length>0?<div className="rounded-lg bg-[#00509E]/10 border border-[#1A6DC2]/30 p-3 space-y-2"><p className="text-xs flex gap-1.5 items-center font-semibold"><Sparkles className="w-3.5 h-3.5"/>Sugestões do Gemini</p><p className="text-[11px] text-[var(--text-secondary)]">Regiões aproximadas do assunto e fundo. Confira a cobertura antes de usar; não é recorte de contorno.</p><button className={primaryClass+' w-full'} disabled={busy||!available.length||masks.length>=MAX_MASKS} onClick={()=>accept(available)}>{available.length?'Adicionar sugestões ('+Math.min(available.length,MAX_MASKS-masks.length)+')':'Sugestões já adicionadas'}</button></div>:<p className="text-[11px] text-[var(--text-secondary)]">Crie máscaras manuais mesmo sem IA. As sugestões de assunto aparecem quando o Gemini retornar regiões válidas.</p>}
    {!!tonalSuggestions.length&&<button className={buttonClass+' w-full'} disabled={busy||!availableTonal.length||masks.length>=MAX_MASKS} onClick={()=>accept(availableTonal)}><Sparkles className="w-3.5 h-3.5"/>{availableTonal.length?'Adicionar sugestões tonais locais':'Sugestões tonais já adicionadas'}</button>}
    {!!masks.length&&<div className="space-y-1.5">{masks.map(mask=><div key={mask.id} className={'flex items-center gap-1 rounded-lg border '+(mask.id===active?.id?'border-[#FFC72C] bg-[var(--bg-elevated)]':'border-[var(--border-color)]')}><button onClick={()=>onSelect(mask.id)} className="min-w-0 flex-1 text-left px-3 py-2.5 text-sm truncate"><span className="font-semibold">{mask.label}</span>{!mask.enabled&&<span className="ml-1 text-[10px] text-[var(--text-muted)]">Desligada</span>}</button><button disabled={busy} title={mask.enabled?'Desativar máscara':'Ativar máscara'} aria-label={mask.enabled?'Desativar '+mask.label:'Ativar '+mask.label} className="p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" onClick={()=>onChange(masks.map(m=>m.id===mask.id?{...m,enabled:!m.enabled}:m))}>{mask.enabled?<Eye className={iconClass}/>:<EyeOff className={iconClass}/>}</button><button disabled={busy} title="Excluir máscara" aria-label={'Excluir '+mask.label} className="p-2 text-[var(--text-secondary)] hover:text-rose-400" onClick={()=>onChange(masks.filter(m=>m.id!==mask.id))}><Trash2 className="w-3.5 h-3.5"/></button></div>)}</div>}
    {active&&<>
      <div className="border-t border-[var(--border-color)] pt-3 space-y-3">
        <label className="block text-sm font-medium">Nome<input disabled={busy} className={selectClass+' mt-1'} maxLength={60} value={active.label} onChange={e=>update({label:e.target.value},'label')}/></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={shown} onChange={e=>onShow(e.target.checked)}/>Mostrar cobertura em vermelho (mesmo desligada)</label>
        <label className="flex items-center gap-2 text-sm"><input disabled={busy} type="checkbox" checked={active.invert} onChange={e=>update({invert:e.target.checked})}/>Inverter seleção</label>
        <div className="studio-control-grid"><Range label="Intensidade" min={0} max={100} unit="%" value={active.opacity} disabled={busy} onChange={v=>update({opacity:v},'opacity')}/>
        <Range label="Suavidade da transição" min={10} max={100} unit="%" value={active.feather} disabled={busy} onChange={v=>update({feather:v},'feather')}/></div>
        {active.kind==='warm-colors'&&<p className="text-[11px] text-[var(--text-secondary)]">Seleciona cores quentes por matiz e saturação. Pode incluir pele, objetos e luzes: não identifica pessoas nem tons de pele com precisão.</p>}
        {active.kind==='region'&&selectedRegion&&<div className="space-y-3 rounded-lg border border-[var(--border-color)] p-3">
          <div className="flex gap-2"><select aria-label="Região ativa" className={selectClass} value={Math.min(regionIndex,active.regions.length-1)} onChange={e=>onRegion(Number(e.target.value))}>{active.regions.map((_,i)=><option key={i} value={i}>Região {i+1}</option>)}</select><button className={buttonClass+' !px-2'} disabled={busy||active.regions.length>=MAX_REGIONS} aria-label="Adicionar outra região" onClick={()=>{update({regions:[...active.regions,{cx:.5,cy:.5,rx:.25,ry:.25}]});onRegion(active.regions.length)}}><Plus className={iconClass}/></button><button className={buttonClass+' !px-2'} disabled={busy||active.regions.length<=1} aria-label="Remover região ativa" onClick={()=>{update({regions:active.regions.filter((_,i)=>i!==Math.min(regionIndex,active.regions.length-1))});onRegion(0)}}><Trash2 className={iconClass}/></button></div>
          <button className={buttonClass+' w-full'} disabled={busy} onClick={onPosition}><LocateFixed className={iconClass}/>{positioning?'Cancelar posicionamento':'Posicionar na foto'}</button>
          <details className="border-t border-[var(--border-color)] pt-2"><summary className="cursor-pointer select-none text-sm font-medium py-2 list-none studio-details-summary">Posição e tamanho da região</summary><div className="studio-control-grid pt-2">{([['cx','Centro horizontal',0,1],['cy','Centro vertical',0,1],['rx','Raio horizontal',.02,1],['ry','Raio vertical',.02,1]] as const).map(([key,label,min,max])=><Range key={key} label={label} min={Math.round(min*100)} max={max*100} value={Math.round(selectedRegion[key]*100)} unit="%" disabled={busy} onChange={v=>updateRegion(key,v/100)}/>)}</div></details>
        </div>}
      </div>
      <div className="border-t border-[var(--border-color)] pt-3 space-y-3">
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Ajustes desta máscara</h3><button className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]" disabled={busy} onClick={()=>update({edits:{}})}><RotateCcw className="w-3 h-3"/>Zerar</button></div>
        <div className="studio-control-grid">{(Object.entries(LOCAL_CONTROLS) as [LocalControl,typeof LOCAL_CONTROLS[LocalControl]][]).map(([key,control])=><Range key={key} {...control} value={active.edits[key]??0} disabled={busy} onChange={v=>{update({edits:{...active.edits,[key]:v}},key);onShow(false)}}/>)}</div>
      </div>
    </>}
  </div>
}
