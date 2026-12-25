import { useId,useRef,useState,type ReactNode } from 'react'
import { RotateCcw,Save,Trash2 } from 'lucide-react'
import type { AdvancedColor,CurveChannel,HslBand,GradeZone,ColorTriplet,PhotoAdjustments } from '../types/photo'
import { CURVE_CHANNELS,CURVE_INPUTS,HSL_BANDS,GRADE_ZONES,normalizeAdvancedColor } from '../../shared/advancedColor.js'
import { sampleToneCurve } from '../services/advancedColorEngine'
import { loadColorPresets,saveColorPresets,createColorPreset,MAX_COLOR_PRESETS,type ColorPreset } from '../services/colorPresets'
import { buttonClass,primaryClass } from './WorkspaceToolbar'

const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
const curveLabels:Record<CurveChannel,string>={rgb:'RGB',red:'Vermelho',green:'Verde',blue:'Azul'}
const curveColors:Record<CurveChannel,string>={rgb:'#d1d5db',red:'#ef7777',green:'#55c98a',blue:'#6aa9ff'}
const bandLabels:Record<HslBand,string>={red:'Vermelho',orange:'Laranja',yellow:'Amarelo',green:'Verde',aqua:'Ciano',blue:'Azul',purple:'Roxo',magenta:'Magenta'}
const bandColors:Record<HslBand,string>={red:'#eb5359',orange:'#ea953e',yellow:'#e5ca49',green:'#54b66a',aqua:'#48b8c3',blue:'#548bea',purple:'#9362db',magenta:'#d961ad'}
const zoneLabels:Record<GradeZone,string>={shadows:'Sombras',midtones:'Meios-tons',highlights:'Realces'}
type Section='basic'|'curves'|'hsl'|'grading'|'presets'
const sections:readonly [Section,string][]=[['basic','Básico'],['curves','Curvas'],['hsl','HSL'],['grading','Grading'],['presets','Presets']]
const selectStyle='w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2.5 text-sm'
const activeClass='!border-[#FFC72C] !bg-[var(--bg-surface)]'
function Slider({label,value,min,max,unit='',disabled,onChange}:{label:string;value:number;min:number;max:number;unit?:string;disabled:boolean;onChange:(v:number)=>void}){
  const id=useId()
  return <div className="min-w-0 space-y-1"><div className="flex items-center justify-between gap-2"><label htmlFor={id} className="text-sm font-medium">{label}</label><output htmlFor={id} className="font-mono text-sm tabular-nums text-[var(--text-primary)]">{value}{unit}</output></div><input id={id} className="studio-range w-full" type="range" step={1} min={min} max={max} value={value} disabled={disabled} onChange={e=>onChange(Number(e.target.value))}/></div>
}

function Curves({value,disabled,onChange}:{value:AdvancedColor;disabled:boolean;onChange:(v:AdvancedColor,key?:string)=>void}){
  const [channel,setChannel]=useState<CurveChannel>('rgb')
  const [point,setPoint]=useState(2)
  const dragging=useRef<number|null>(null)
  const points=value.curves[channel]
  const min=point===0?0:points[point-1],max=point===4?100:points[point+1]
  const changePoint=(index:number,next:number)=>{
    const curve=[...points];curve[index]=Math.round(clamp(next,index===0?0:curve[index-1],index===4?100:curve[index+1]))
    onChange({...value,curves:{...value.curves,[channel]:curve}},'curve-'+channel+'-'+index)
  }
  const path=Array.from({length:81},(_,i)=>{const x=i/80;return (i?'L':'M')+(10+x*240).toFixed(2)+' '+(250-sampleToneCurve(points,x)*240).toFixed(2)}).join(' ')
  const position=(svg:SVGSVGElement,clientX:number,clientY:number)=>{
    const rect=svg.getBoundingClientRect(),size=Math.min(rect.width,rect.height),left=rect.left+(rect.width-size)/2,top=rect.top+(rect.height-size)/2
    return {index:Math.round(clamp(((clientX-left)/size*260-10)/60,0,4)),output:clamp((250-(clientY-top)/size*260)/2.4,0,100)}
  }
  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Curvas de tons</h3><button className={buttonClass} disabled={disabled} onClick={()=>onChange({...value,curves:{...value.curves,[channel]:[...CURVE_INPUTS]}})}><RotateCcw className="w-3.5 h-3.5"/>Zerar canal</button></div>
    <div className="grid grid-cols-4 gap-1.5">{CURVE_CHANNELS.map(k=><button key={k} className={buttonClass+' !px-1 '+(channel===k?activeClass:'')} aria-pressed={channel===k} onClick={()=>setChannel(k)}><span style={{background:curveColors[k]}} className="w-2 h-2 rounded-full shrink-0"/><span className="truncate">{curveLabels[k]}</span></button>)}</div>
    <div className="rounded-xl bg-[#14191f] border border-[var(--border-color)] p-2">
      <svg viewBox="0 0 260 260" aria-label={'Curva '+curveLabels[channel]+': arraste os pontos; controles de teclado abaixo'} role="img" className="w-full max-h-[270px] touch-none select-none mx-auto" onPointerDown={e=>{
        if(disabled||!e.isPrimary||e.button!==0)return
        const pos=position(e.currentTarget,e.clientX,e.clientY);dragging.current=pos.index;setPoint(pos.index)
        e.currentTarget.setPointerCapture(e.pointerId);changePoint(pos.index,pos.output)
      }} onPointerMove={e=>{if(dragging.current!==null&&e.currentTarget.hasPointerCapture(e.pointerId))changePoint(dragging.current,position(e.currentTarget,e.clientX,e.clientY).output)}} onPointerUp={()=>{dragging.current=null}} onPointerCancel={()=>{dragging.current=null}} onLostPointerCapture={()=>{dragging.current=null}}>
        {CURVE_INPUTS.map((_,i)=><g key={i}><line x1={10+i*60} x2={10+i*60} y1="10" y2="250" stroke="#39434d" strokeWidth=".8"/><line x1="10" x2="250" y1={250-i*60} y2={250-i*60} stroke="#39434d" strokeWidth=".8"/></g>)}
        <path d="M 10 250 L 250 10" stroke="#737d86" strokeDasharray="4 5" fill="none"/>
        <path d={path} stroke={curveColors[channel]} strokeWidth="2.5" fill="none" strokeLinecap="round"/>
        {points.map((v,i)=><circle key={i} cx={10+i*60} cy={250-v*2.4} r={point===i?6:4.5} fill={point===i?'#FFC72C':curveColors[channel]} stroke="#14191f" strokeWidth="1.5" className={disabled?'':'cursor-ns-resize'}/>)}
      </svg>
      <div className="flex justify-between text-[11px] text-gray-400 px-1"><span>Sombras</span><span>Meios-tons</span><span>Realces</span></div>
    </div>
    <div className="grid grid-cols-5 gap-1.5">{CURVE_INPUTS.map((v,i)=><button key={v} className={buttonClass+' !px-1 '+(point===i?activeClass:'')} aria-pressed={point===i} aria-label={'Selecionar ponto de entrada '+v+'%'} onClick={()=>setPoint(i)}>{v}%</button>)}</div>
    <Slider label={'Saída do ponto '+CURVE_INPUTS[point]+'%'} min={min} max={max} unit="%" value={points[point]} disabled={disabled||min===max} onChange={v=>changePoint(point,v)}/>
    <p className="text-xs text-[var(--text-secondary)]">RGB altera a luminância; os canais individuais alteram as cores. Arraste os cinco pontos ou use o controle numérico.</p>
  </div>
}

function Hsl({value,disabled,onChange}:{value:AdvancedColor;disabled:boolean;onChange:(v:AdvancedColor,key?:string)=>void}){
  const [band,setBand]=useState<HslBand>('orange')
  const selected=value.hsl[band]
  const update=(field:keyof ColorTriplet,v:number)=>onChange({...value,hsl:{...value.hsl,[band]:{...selected,[field]:v}}},'hsl-'+band+'-'+field)
  return <div className="space-y-4">
    <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Misturador de cores</h3><button className={buttonClass} disabled={disabled} onClick={()=>onChange({...value,hsl:{...value.hsl,[band]:{hue:0,saturation:0,luminance:0}}})}><RotateCcw className="w-3.5 h-3.5"/>Zerar cor</button></div>
    <div className="grid grid-cols-4 gap-2">{HSL_BANDS.map(k=><button key={k} onClick={()=>setBand(k)} aria-pressed={k===band} className={buttonClass+' flex-col !px-1 !py-2 '+(k===band?activeClass:'')}><span className="h-5 w-5 rounded-full ring-1 ring-black/20" style={{background:bandColors[k]}}/><span className="text-[11px]">{bandLabels[k]}</span></button>)}</div>
    <div className="flex items-center gap-2"><span style={{background:bandColors[band]}} className="w-3 h-3 rounded-full"/><b className="text-sm">{bandLabels[band]}</b></div>
    <Slider label="Matiz" min={-60} max={60} unit="°" value={selected.hue} disabled={disabled} onChange={v=>update('hue',v)}/>
    <Slider label="Saturação" min={-100} max={100} value={selected.saturation} disabled={disabled} onChange={v=>update('saturation',v)}/>
    <Slider label="Luminosidade" min={-100} max={100} value={selected.luminance} disabled={disabled} onChange={v=>update('luminance',v)}/>
  </div>
}

function Grading({value,disabled,onChange}:{value:AdvancedColor;disabled:boolean;onChange:(v:AdvancedColor,key?:string)=>void}){
  const [zone,setZone]=useState<GradeZone>('midtones')
  const selected=value.grading[zone]
  const update=(patch:Partial<ColorTriplet>,key:string)=>onChange({...value,grading:{...value.grading,[zone]:{...selected,...patch}}},'grade-'+zone+'-'+key)
  const pointer=(e:React.PointerEvent<HTMLDivElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect(),x=(e.clientX-rect.left-rect.width/2)/(rect.width/2),y=(e.clientY-rect.top-rect.height/2)/(rect.height/2)
    const saturation=Math.round(clamp(Math.hypot(x,y)*100,0,100))
    const hue=saturation===0?selected.hue:Math.round((Math.atan2(y,x)*180/Math.PI+360)%360)%360
    update({hue,saturation},'wheel')
  }
  const angle=selected.hue*Math.PI/180, left=50+Math.cos(angle)*selected.saturation*.46,top=50+Math.sin(angle)*selected.saturation*.46
  return <div className="space-y-4">
    <div className="flex justify-between items-center"><h3 className="text-sm font-semibold">Color grading</h3><button className={buttonClass} disabled={disabled} onClick={()=>onChange({...value,grading:{...value.grading,[zone]:{hue:0,saturation:0,luminance:0}}})}><RotateCcw className="w-3.5 h-3.5"/>Zerar faixa</button></div>
    <div className="grid grid-cols-3 gap-1.5">{GRADE_ZONES.map(k=><button key={k} className={buttonClass+' !px-1 '+(zone===k?activeClass:'')} aria-pressed={zone===k} onClick={()=>setZone(k)}>{zoneLabels[k]}</button>)}</div>
    <div className="flex flex-col items-center gap-2">
      <div role="img" aria-label={'Roda cromática: '+zoneLabels[zone]+'. Controle por arrasto ou sliders abaixo.'} className={'alatus-color-wheel relative aspect-square w-full max-w-[190px] rounded-full touch-none select-none '+(disabled?'opacity-60':'cursor-crosshair')} onPointerDown={e=>{if(disabled||!e.isPrimary||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);pointer(e)}} onPointerMove={e=>{if(!disabled&&e.currentTarget.hasPointerCapture(e.pointerId))pointer(e)}}>
        <span className="absolute h-4 w-4 rounded-full border-2 border-white shadow-[0_0_3px_2px_#0009] pointer-events-none" style={{left:left+'%',top:top+'%',transform:'translate(-50%,-50%)',background:'hsl('+selected.hue+' '+selected.saturation+'% 50%)'}}/>
      </div>
      <span className="text-xs text-[var(--text-secondary)]">{zoneLabels[zone]}</span>
    </div>
    <Slider label="Matiz" min={0} max={359} unit="°" value={selected.hue} disabled={disabled} onChange={v=>update({hue:v},'hue')}/>
    <Slider label="Intensidade da cor" min={0} max={100} unit="%" value={selected.saturation} disabled={disabled} onChange={v=>update({saturation:v},'saturation')}/>
    <Slider label="Luminosidade" min={-100} max={100} value={selected.luminance} disabled={disabled} onChange={v=>update({luminance:v},'luminance')}/>
  </div>
}

function Presets({adjustments,photoId,photoIds,selection,disabled,onApply}:{adjustments:PhotoAdjustments;photoId:string;photoIds:string[];selection:ReadonlySet<string>;disabled:boolean;onApply:(p:ColorPreset,ids:string[])=>void}){
  const [presets,setPresets]=useState(()=>{try{return loadColorPresets(window.localStorage)}catch{return []}})
  const [selectedId,setSelectedId]=useState('')
  const [name,setName]=useState('')
  const [scope,setScope]=useState<'current'|'selected'|'all'>('current')
  const [message,setMessage]=useState('')
  const [confirmDelete,setConfirmDelete]=useState(false)
  const active=presets.find(p=>p.id===selectedId)
  const ids=scope==='current'?[photoId]:scope==='selected'?photoIds.filter(id=>selection.has(id)):photoIds
  const persist=(next:ColorPreset[])=>{
    try{saveColorPresets(window.localStorage,next);setPresets(next);return true}catch{setMessage('Não foi possível salvar presets neste navegador. Verifique o armazenamento.');return false}
  }
  const save=()=>{
    if(!name.trim()||presets.length>=MAX_COLOR_PRESETS)return
    if(presets.some(p=>p.name.toLocaleLowerCase('pt-BR')===name.trim().toLocaleLowerCase('pt-BR'))){setMessage('Já existe um preset com esse nome. Use outro nome.');return}
    const preset=createColorPreset(crypto.randomUUID(),name,adjustments)
    if(persist([...presets,preset])){setSelectedId(preset.id);setName('');setConfirmDelete(false);setMessage('Preset salvo neste navegador.')}
  }
  return <div className="space-y-4">
    <div><h3 className="text-sm font-semibold">Meus presets</h3><p className="text-xs text-[var(--text-secondary)] mt-1">Salve seu estilo de cor e contraste. Exposição, balanço de branco, detalhes, geometria e máscaras de cada foto são preservados.</p></div>
    <div className="rounded-lg border border-[var(--border-color)] p-3 space-y-2"><label className="text-sm font-medium block">Nome do novo preset<input className={selectStyle+' mt-1.5'} disabled={disabled} value={name} maxLength={60} placeholder="Ex.: Aviva Church – Natural" onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();save()}}}/></label><button className={primaryClass+' w-full'} disabled={disabled||!name.trim()||presets.length>=MAX_COLOR_PRESETS} onClick={save}><Save className="w-4 h-4"/>Salvar estilo desta foto</button></div>
    <label className="block text-sm font-medium">Preset salvo<select className={selectStyle+' mt-1.5'} value={selectedId} onChange={e=>{setSelectedId(e.target.value);setConfirmDelete(false);setMessage('')}}><option value="">Selecione um preset</option>{presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <label className="block text-sm font-medium">Aplicar em<select className={selectStyle+' mt-1.5'} value={scope} onChange={e=>setScope(e.target.value as typeof scope)}><option value="current">Foto atual</option><option value="selected">Fotos selecionadas ({photoIds.filter(id=>selection.has(id)).length})</option><option value="all">Lote inteiro ({photoIds.length})</option></select></label>
    <button className={primaryClass+' w-full'} disabled={disabled||!active||!ids.length} onClick={()=>{if(active){onApply(active,ids);setMessage('Pronto. Você pode desfazer o preset no histórico de edição.')}}}>Aplicar a {ids.length} foto(s)</button>
    {active&&<div>{confirmDelete?<div className="flex gap-2"><button className={buttonClass+' flex-1'} onClick={()=>setConfirmDelete(false)}>Cancelar</button><button className={buttonClass+' flex-1 !text-rose-400'} disabled={disabled} onClick={()=>{if(persist(presets.filter(p=>p.id!==active.id))){setSelectedId('');setConfirmDelete(false);setMessage('Preset excluído. As edições anteriores permanecem.')}}}>Confirmar exclusão</button></div>:<button className={buttonClass+' w-full'} disabled={disabled} onClick={()=>setConfirmDelete(true)}><Trash2 className="w-4 h-4"/>Excluir preset</button>}</div>}
    <p className="text-xs text-[var(--text-secondary)]">{presets.length}/{MAX_COLOR_PRESETS} presets · Salvos somente neste navegador.</p>
    {message&&<p role="status" className="text-xs text-[var(--text-secondary)]">{message}</p>}
  </div>
}

export function AdvancedColorPanel({adjustments,disabled,onChange,children,photoId,photoIds,selection,onApplyPreset}:{adjustments:PhotoAdjustments;disabled:boolean;onChange:(v:AdvancedColor,key?:string)=>void;children:ReactNode;photoId:string;photoIds:string[];selection:ReadonlySet<string>;onApplyPreset:(p:ColorPreset,ids:string[])=>void}){
  const [section,setSection]=useState<Section>('basic')
  const value=normalizeAdvancedColor(adjustments.advancedColor)
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-1.5" aria-label="Ferramentas de cor">{sections.map(([id,label])=><button key={id} className={buttonClass+' flex-1 !px-2 '+(section===id?activeClass:'')} aria-pressed={section===id} onClick={()=>setSection(id)}>{label}</button>)}</div>
    {section==='basic'&&children}
    {section==='curves'&&<Curves value={value} disabled={disabled} onChange={onChange}/>}
    {section==='hsl'&&<Hsl value={value} disabled={disabled} onChange={onChange}/>}
    {section==='grading'&&<Grading value={value} disabled={disabled} onChange={onChange}/>}
    {section==='presets'&&<Presets adjustments={adjustments} photoId={photoId} photoIds={photoIds} selection={selection} disabled={disabled} onApply={onApplyPreset}/>}
    {section!=='presets'&&<div className="border-t border-[var(--border-color)] pt-4 space-y-2">
      <Slider label="Proteção cromática de pele" value={value.skinProtection} min={0} max={100} unit="%" disabled={disabled} onChange={v=>onChange({...value,skinProtection:v},'skin-protection')}/>
      <p className="text-xs text-[var(--text-secondary)]">Reduz mudanças cromáticas das curvas por canal, HSL e grading em cores quentes semelhantes à pele. Não identifica pessoas; pode proteger objetos e luzes quentes. Não altera luminosidade por tonalidade da pele.</p>
      <button className={buttonClass+' w-full'} disabled={disabled} onClick={()=>onChange(normalizeAdvancedColor(undefined))}><RotateCcw className="w-3.5 h-3.5"/>Restaurar somente cor avançada</button>
    </div>}
  </div>
}
