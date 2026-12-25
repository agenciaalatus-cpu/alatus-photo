import {DEVELOP_BOUNDS,parseDevelop,samplePointCurve,type DevelopEffects,type DevelopKey} from '../services/developEffects'
import { useId,useRef,useState,type ReactNode } from 'react'
import { RotateCcw,Save,Trash2,Download,Upload,Loader2 } from 'lucide-react'
import type { AdvancedColor,CurveChannel,HslBand,GradeZone,ColorTriplet,PhotoAdjustments } from '../types/photo'
import { CURVE_CHANNELS,CURVE_INPUTS,HSL_BANDS,GRADE_ZONES,normalizeAdvancedColor } from '../../shared/advancedColor.js'
import { sampleToneCurve } from '../services/advancedColorEngine'
import { loadColorPresets,saveColorPresets,createColorPreset,MAX_COLOR_PRESETS,isLightroomPreset,uniquePresetName,serializeNativePreset,type ColorPreset } from '../services/colorPresets'
import { buttonClass,primaryClass } from './WorkspaceToolbar'
import { decodePresetBytes,exportLightroomXmp,exportLightroomZip,importPresetDocument,MAX_PRESET_BYTES } from '../services/lightroomXmp'
import { safeFilenamePart } from '../services/exportIntegrity'

const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
const curveLabels:Record<CurveChannel,string>={rgb:'RGB',red:'Vermelho',green:'Verde',blue:'Azul'}
const curveColors:Record<CurveChannel,string>={rgb:'#d1d5db',red:'#ef7777',green:'#55c98a',blue:'#6aa9ff'}
const bandLabels:Record<HslBand,string>={red:'Vermelho',orange:'Laranja',yellow:'Amarelo',green:'Verde',aqua:'Ciano',blue:'Azul',purple:'Roxo',magenta:'Magenta'}
const bandColors:Record<HslBand,string>={red:'#eb5359',orange:'#ea953e',yellow:'#e5ca49',green:'#54b66a',aqua:'#48b8c3',blue:'#548bea',purple:'#9362db',magenta:'#d961ad'}
const zoneLabels:Record<GradeZone,string>={shadows:'Sombras',midtones:'Meios-tons',highlights:'Realces'}
type Section='basic'|'curves'|'hsl'|'grading'|'finish'|'presets'
const sections:readonly [Section,string][]=[['basic','Básico'],['curves','Curvas'],['hsl','HSL'],['grading','Grading'],['finish','Pro'],['presets','Presets']]
const selectStyle='w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2.5 text-sm'
const activeClass='!border-[#FFC72C] !bg-[var(--bg-surface)]'
function Slider({label,value,min,max,unit='',step=1,disabled,onChange}:{label:string;value:number;min:number;max:number;unit?:string;step?:number;disabled:boolean;onChange:(v:number)=>void}){
  const id=useId()
  return <div className="min-w-0 space-y-1"><div className="flex items-center justify-between gap-2"><label htmlFor={id} className="text-sm font-medium">{label}</label><output htmlFor={id} className="font-mono text-sm tabular-nums text-[var(--text-primary)]">{value}{unit}</output></div><input id={id} className="studio-range w-full" type="range" step={step} min={min} max={max} value={value} disabled={disabled} onChange={e=>onChange(Number(e.target.value))}/></div>
}

function Curves({value,develop,disabled,onChange}:{value:AdvancedColor;develop:DevelopEffects;disabled:boolean;onChange:(v:AdvancedColor,key?:string)=>void}){
  const [channel,setChannel]=useState<CurveChannel>('rgb')
  const [point,setPoint]=useState(2)
  const dragging=useRef<number|null>(null)
  const points=value.curves[channel]
  const imported=develop.pointCurves?.[channel]
  const min=point===0?0:points[point-1],max=point===4?100:points[point+1]
  const changePoint=(index:number,next:number)=>{
    const curve=[...points];curve[index]=Math.round(clamp(next,index===0?0:curve[index-1],index===4?100:curve[index+1]))
    onChange({...value,curves:{...value.curves,[channel]:curve}},'curve-'+channel+'-'+index)
  }
  const path=Array.from({length:81},(_,i)=>{const x=i/80;return (i?'L':'M')+(10+x*240).toFixed(2)+' '+(250-(imported?samplePointCurve(imported,x):sampleToneCurve(points,x))*240).toFixed(2)}).join(' ')
  const position=(svg:SVGSVGElement,clientX:number,clientY:number)=>{
    const rect=svg.getBoundingClientRect(),size=Math.min(rect.width,rect.height),left=rect.left+(rect.width-size)/2,top=rect.top+(rect.height-size)/2
    return {index:Math.round(clamp(((clientX-left)/size*260-10)/60,0,4)),output:clamp((250-(clientY-top)/size*260)/2.4,0,100)}
  }
  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Curvas de tons</h3><button className={buttonClass} disabled={disabled} onClick={()=>onChange({...value,curves:{...value.curves,[channel]:[...CURVE_INPUTS]}},'curve-'+channel+'-reset')}><RotateCcw className="w-3.5 h-3.5"/>Zerar canal</button></div>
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
    {imported&&<p className="text-xs text-amber-500">Curva XMP original: {imported.length} pontos. Mover um controle ou zerar o canal substitui a curva importada pelos 5 pontos manuais.</p>}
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

const proGroups:readonly {label:string;controls:readonly [DevelopKey,string,number][]}[]=[
  {label:'Presença e atmosfera',controls:[['texture','Textura',0],['clarity','Claridade',0],['dehaze','Desembaçar',0]]},
  {label:'Calibração RGB',controls:[['redHue','Matiz do vermelho primário',0],['redSat','Saturação do vermelho primário',0],['greenHue','Matiz do verde primário',0],['greenSat','Saturação do verde primário',0],['blueHue','Matiz do azul primário',0],['blueSat','Saturação do azul primário',0],['shadowTint','Matiz das sombras',0]]},
  {label:'Curva paramétrica',controls:[['parametricShadows','Sombras',0],['parametricDarks','Escuros',0],['parametricLights','Claros',0],['parametricHighlights','Realces',0],['shadowSplit','Divisão das sombras',25],['midtoneSplit','Divisão média',50],['highlightSplit','Divisão dos realces',75]]},
  {label:'Color grading',controls:[['gradeBalance','Balanço',0],['gradeBlending','Mesclagem',50],['globalHue','Matiz global',0],['globalSat','Saturação global',0],['globalLum','Luminosidade global',0]]},
  {label:'Acabamento',controls:[['vignette','Vinheta',0],['vignetteMidpoint','Ponto médio',50],['postVignette','Vinheta pós-corte',0],['postMidpoint','Ponto médio pós-corte',50],['postFeather','Suavidade',50],['grain','Granulação',0],['grainSize','Tamanho do grão',25],['grainRoughness','Aspereza do grão',50]]},
  {label:'Detalhes avançados',controls:[['sharpenRadius','Raio da nitidez',1],['sharpenDetail','Detalhe da nitidez',25],['sharpenMasking','Máscara de nitidez',0],['luminanceDetail','Detalhe do ruído de luminância',50],['luminanceContrast','Contraste do ruído de luminância',0],['colorNoise','Redução de ruído de cor',0],['colorNoiseDetail','Detalhe do ruído de cor',50],['colorNoiseSmoothness','Suavidade do ruído de cor',50]]}
]
function ProDevelop({value,disabled,onChange}:{value:DevelopEffects;disabled:boolean;onChange:(v:DevelopEffects,key?:string)=>void}){
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Revelação Pro</h3><button className={buttonClass} disabled={disabled} onClick={()=>onChange(value.pointCurves?{pointCurves:value.pointCurves}:{})}><RotateCcw className="w-3.5 h-3.5"/>Zerar Pro</button></div>
    <p className="text-xs text-[var(--text-secondary)]">Controles de acabamento e parâmetros adicionais XMP. Ajustes de câmera e Lightroom são aproximações em sRGB.</p>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.monochrome??false} disabled={disabled} onChange={e=>onChange({...value,monochrome:e.target.checked},'monochrome')}/>Preto e branco</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.fullSaturation??false} disabled={disabled} onChange={e=>onChange({...value,fullSaturation:e.target.checked},'fullSaturation')}/>Saturação de alcance completo (−50 = cinza)</label>
    {value.monochrome&&<details className="rounded-lg border border-[var(--border-color)] p-3 space-y-3"><summary className="cursor-pointer text-sm font-semibold">Misturador P&B</summary>{HSL_BANDS.map(k=><Slider key={k} label={bandLabels[k]} min={-100} max={100} value={value.bwMix?.[k]??0} disabled={disabled} onChange={v=>onChange({...value,bwMix:{...value.bwMix,[k]:v}},'bw-'+k)}/>)}</details>}
    {proGroups.map((group,i)=><details key={group.label} className="rounded-lg border border-[var(--border-color)] p-3 space-y-3" open={i===0?true:undefined}><summary className="cursor-pointer text-sm font-semibold">{group.label}</summary>{group.controls.map(([key,label,fallback])=><Slider key={key} label={label} min={DEVELOP_BOUNDS[key][0]} max={DEVELOP_BOUNDS[key][1]} step={key==='sharpenRadius'?.1:1} value={value[key]??fallback} disabled={disabled} onChange={v=>onChange({...value,[key]:v},key)}/>)}</details>)}
  </div>
}

function Presets({adjustments,photoId,photoIds,selection,disabled,onApply}:{adjustments:PhotoAdjustments;photoId:string;photoIds:string[];selection:ReadonlySet<string>;disabled:boolean;onApply:(p:ColorPreset,ids:string[])=>void}){
  const [presets,setPresets]=useState(()=>{try{return loadColorPresets(window.localStorage)}catch{return []}})
  const [selectedId,setSelectedId]=useState('')
  const [name,setName]=useState('')
  const [scope,setScope]=useState<'current'|'selected'|'all'>('current')
  const [presetMode,setPresetMode]=useState<'faithful'|'protect'>('faithful')
  const [message,setMessage]=useState('')
  const [confirmDelete,setConfirmDelete]=useState(false)
  const [importing,setImporting]=useState(false)
  const [exporting,setExporting]=useState(false)
  const [importErrors,setImportErrors]=useState<string[]>([])
  const upload=useRef<HTMLInputElement>(null)
  const busy=disabled||importing||exporting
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
  const importFiles=async(files:File[])=>{
    if(busy||!files.length)return
    setImporting(true);setImportErrors([]);setMessage('')
    const next=[...presets],errors:string[]=[]
    let imported=0,lastId=''
    try{
      // Bounded file selection and storage; no networking.
      for(const file of files.slice(0,MAX_COLOR_PRESETS)){
        if(next.length>=MAX_COLOR_PRESETS){errors.push('Limite de '+MAX_COLOR_PRESETS+' presets atingido; arquivos restantes não foram importados.');break}
        try{
          if(file.size>MAX_PRESET_BYTES)throw Error('Arquivo excede o limite de 1 MB.')
          const text=decodePresetBytes(await file.arrayBuffer()),preset=importPresetDocument(text,file.name,crypto.randomUUID())
          const named={...preset,name:uniquePresetName(preset.name,next)}
          next.push(named);imported++;lastId=named.id
        }catch(error){errors.push(file.name+': '+(error instanceof Error?error.message:'Arquivo inválido.'))}
      }
      if(files.length>MAX_COLOR_PRESETS)errors.push('Selecione no máximo '+MAX_COLOR_PRESETS+' arquivos por importação.')
      if(imported&&persist(next)){
        setSelectedId(lastId);setConfirmDelete(false)
        setMessage(imported+' preset(s) importado(s). Revise a compatibilidade antes de aplicar.')
      }else if(!imported)setMessage('Nenhum preset importado.')
      setImportErrors(errors)
    }finally{setImporting(false)}
  }
  const triggerDownload=(blob:Blob,filename:string)=>{
    const url=URL.createObjectURL(blob),a=document.createElement('a')
    a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000)
  }
  const downloadAll=async()=>{
    if(busy||!presets.length)return
    setExporting(true)
    try{
      const blob=await exportLightroomZip(presets)
      triggerDownload(blob,'Alatus-Photo-Presets.zip')
      setMessage('Biblioteca XMP gerada. Importe o ZIP no Lightroom Classic ou extraia os arquivos.')
    }catch{setMessage('Não foi possível gerar a biblioteca de presets.')}finally{setExporting(false)}
  }
  const download=(format:'xmp'|'json')=>{
    if(!active||busy)return
    try{
      const text=format==='xmp'?exportLightroomXmp(active):serializeNativePreset(active)
      const blob=new Blob([text],{type:format==='xmp'?'application/rdf+xml;charset=utf-8':'application/json;charset=utf-8'})
      triggerDownload(blob,(safeFilenamePart(active.name).slice(0,80)||'Alatus - Preset')+(format==='xmp'?'.xmp':'.alatus.json'))
      setMessage(format==='xmp'?'Arquivo XMP gerado. A conversão é aproximada; importe no Lightroom.':'Backup Alatus gerado.')
    }catch{setMessage('Não foi possível gerar o arquivo de preset.')}
  }
  return <div className="space-y-4">
    <div><h3 className="text-sm font-semibold">Meus presets</h3><p className="text-xs text-[var(--text-secondary)] mt-1">Salve seus estilos ou importe presets do Lightroom (.xmp). Os estilos do Alatus preservam exposição, balanço de branco, intensidade básica de nitidez/ruído e máscaras. Presets importados podem incluir ajustes de luz, detalhes e acabamento. Reimporte seus XMP para aproveitar a conversão Pro.</p></div>
    <div className="rounded-lg border border-[var(--border-color)] p-3 space-y-2">
      <label className="text-sm font-medium block">Nome do novo preset<input className={selectStyle+' mt-1.5'} disabled={busy} value={name} maxLength={60} placeholder="Ex.: Aviva Church – Natural" onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!busy){e.preventDefault();save()}}}/></label>
      <button className={primaryClass+' w-full'} disabled={busy||!name.trim()||presets.length>=MAX_COLOR_PRESETS} onClick={save}><Save className="w-4 h-4"/>Salvar estilo desta foto</button>
      <input ref={upload} type="file" accept=".xmp,.json,application/rdf+xml,application/json" multiple hidden onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void importFiles(files)}}/>
      <button className={buttonClass+' w-full'} disabled={busy||presets.length>=MAX_COLOR_PRESETS} onClick={()=>upload.current?.click()}>{importing?<Loader2 className="w-4 h-4 animate-spin"/>:<Upload className="w-4 h-4"/>}{importing?'Importando…':'Importar XMP / Alatus'}</button>
    </div>
    {importErrors.length>0&&<details className="rounded-lg border border-amber-500/35 p-3 text-xs" open><summary className="cursor-pointer font-semibold text-amber-500">{importErrors.length} aviso(s) na importação</summary><ul className="list-disc pl-4 mt-2 space-y-1 break-words">{importErrors.map((e,i)=><li key={i}>{e}</li>)}</ul></details>}
    <label className="block text-sm font-medium">Preset salvo<select className={selectStyle+' mt-1.5'} disabled={busy} value={selectedId} onChange={e=>{setSelectedId(e.target.value);setConfirmDelete(false);setMessage('')}}><option value="">Selecione um preset</option>{presets.map(p=><option key={p.id} value={p.id}>{p.name}{isLightroomPreset(p)?' · Lightroom':''}</option>)}</select></label>
    {active&&isLightroomPreset(active)&&<div className="rounded-lg border border-[var(--border-color)] p-3 space-y-2"><p className="text-sm font-semibold">Preset Lightroom · conversão Pro</p><p className="text-xs text-[var(--text-secondary)]">{Object.keys(active.basic).length} controles básicos e {Object.keys(active.advanced.curves??{}).length} curvas, {Object.keys(active.advanced.hsl??{}).length} faixas HSL, {Object.keys(active.advanced.grading??{}).length} faixas de grading e {Object.keys(active.develop??{}).length} grupos/controles adicionais Pro. Controles ausentes são preservados.</p>{Object.keys(active.basic).some(k=>!['contrast','saturation','vibrance'].includes(k))&&<p className="text-xs text-amber-500">Este preset inclui ajustes de luz ou detalhes. Revise a foto antes de aplicar em lote.</p>}{active.notes.length>0&&<details className="text-xs text-[var(--text-secondary)]"><summary className="cursor-pointer font-semibold">Compatibilidade e ajustes ignorados ({active.notes.length})</summary><ul className="list-disc pl-4 mt-2 space-y-1 break-words">{active.notes.map((note,i)=><li key={i}>{note}</li>)}</ul></details>}</div>}
    {active&&isLightroomPreset(active)&&<label className="block text-sm font-medium">Modo de aplicação<select className={selectStyle+' mt-1.5'} disabled={busy} value={presetMode} onChange={e=>setPresetMode(e.target.value as typeof presetMode)}><option value="faithful">Fiel aos ajustes XMP</option><option value="protect">Preservar proteção de pele</option></select><span className="block mt-1 text-xs text-[var(--text-secondary)]">{presetMode==='faithful'?'Não reduz os efeitos cromáticos do preset por proteção de pele. Não é uma reprodução do perfil Adobe.':'Mantém a proteção cromática existente da foto nas curvas, HSL e grading.'}</span></label>}
    <label className="block text-sm font-medium">Aplicar em<select className={selectStyle+' mt-1.5'} disabled={busy} value={scope} onChange={e=>setScope(e.target.value as typeof scope)}><option value="current">Foto atual</option><option value="selected">Fotos selecionadas ({photoIds.filter(id=>selection.has(id)).length})</option><option value="all">Lote inteiro ({photoIds.length})</option></select></label>
    <button className={primaryClass+' w-full'} disabled={busy||!active||!ids.length} onClick={()=>{if(active){onApply(isLightroomPreset(active)&&presetMode==='faithful'?{...active,advanced:{...active.advanced,skinProtection:0}}:active,ids);setMessage('Pronto. Você pode desfazer o preset no histórico de edição.')}}}>Aplicar a {ids.length} foto(s)</button>
    {active&&<div className="space-y-2 border-t border-[var(--border-color)] pt-3">
      <div className="studio-control-grid"><button className={buttonClass+' w-full'} disabled={busy} onClick={()=>download('xmp')}><Download className="w-4 h-4"/>Exportar Lightroom (.xmp)</button><button className={buttonClass+' w-full'} disabled={busy} onClick={()=>download('json')}><Download className="w-4 h-4"/>Backup Alatus (.json)</button></div>
      <p className="text-xs text-[var(--text-secondary)]">XMP transfere somente parâmetros compatíveis. Os motores são diferentes e a aparência pode variar; proteção de pele, perfis, máscaras e balanço de branco absoluto não são exportados. JSON conserva o preset completo do Alatus.</p>
      {confirmDelete?<div className="flex gap-2"><button className={buttonClass+' flex-1'} onClick={()=>setConfirmDelete(false)}>Cancelar</button><button className={buttonClass+' flex-1 !text-rose-400'} disabled={busy} onClick={()=>{if(persist(presets.filter(p=>p.id!==active.id))){setSelectedId('');setConfirmDelete(false);setMessage('Preset excluído. As edições anteriores permanecem.')}}}>Confirmar exclusão</button></div>:<button className={buttonClass+' w-full'} disabled={busy} onClick={()=>setConfirmDelete(true)}><Trash2 className="w-4 h-4"/>Excluir preset</button>}
    </div>}
    {presets.length>1&&<button className={buttonClass+' w-full'} disabled={busy} onClick={()=>void downloadAll()}>{exporting?<Loader2 className="w-4 h-4 animate-spin"/>:<Download className="w-4 h-4"/>}Exportar todos para Lightroom (.zip)</button>}
    <p className="text-xs text-[var(--text-secondary)]">{presets.length}/{MAX_COLOR_PRESETS} presets · Salvos neste navegador. Arquivos importados não são enviados ao servidor.</p>
    {message&&<p role="status" className="text-xs text-[var(--text-secondary)]">{message}</p>}
  </div>
}

export function AdvancedColorPanel({adjustments,disabled,onChange,onDevelopChange,children,photoId,photoIds,selection,onApplyPreset}:{adjustments:PhotoAdjustments;disabled:boolean;onChange:(v:AdvancedColor,key?:string)=>void;onDevelopChange:(v:DevelopEffects,key?:string)=>void;children:ReactNode;photoId:string;photoIds:string[];selection:ReadonlySet<string>;onApplyPreset:(p:ColorPreset,ids:string[])=>void}){
  const [section,setSection]=useState<Section>('basic')
  const value=normalizeAdvancedColor(adjustments.advancedColor)
  const develop=parseDevelop(adjustments.develop)
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-1.5" aria-label="Ferramentas de cor">{sections.map(([id,label])=><button key={id} className={buttonClass+' flex-1 !px-2 '+(section===id?activeClass:'')} aria-pressed={section===id} onClick={()=>setSection(id)}>{label}</button>)}</div>
    {section==='basic'&&children}
    {section==='curves'&&<Curves value={value} develop={develop} disabled={disabled} onChange={onChange}/>}
    {section==='hsl'&&<Hsl value={value} disabled={disabled} onChange={onChange}/>}
    {section==='grading'&&<Grading value={value} disabled={disabled} onChange={onChange}/>}
    {section==='finish'&&<ProDevelop value={develop} disabled={disabled} onChange={onDevelopChange}/>}
    {section==='presets'&&<Presets adjustments={adjustments} photoId={photoId} photoIds={photoIds} selection={selection} disabled={disabled} onApply={onApplyPreset}/>}
    {section!=='presets'&&section!=='finish'&&<div className="border-t border-[var(--border-color)] pt-4 space-y-2">
      <Slider label="Proteção cromática de pele" value={value.skinProtection} min={0} max={100} unit="%" disabled={disabled} onChange={v=>onChange({...value,skinProtection:v},'skin-protection')}/>
      <p className="text-xs text-[var(--text-secondary)]">Reduz mudanças cromáticas das curvas por canal, HSL e grading em cores quentes semelhantes à pele. Não identifica pessoas; pode proteger objetos e luzes quentes. Não altera luminosidade por tonalidade da pele.</p>
      <button className={buttonClass+' w-full'} disabled={disabled} onClick={()=>onChange(normalizeAdvancedColor(undefined),'advanced-reset')}><RotateCcw className="w-3.5 h-3.5"/>Restaurar curvas, HSL e grading por faixa</button>
    </div>}
  </div>
}
