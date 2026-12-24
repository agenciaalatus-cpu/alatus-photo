import type { AIAnalysisResult, LocalControl, LocalEdits, LocalMask, MaskKind, MaskRegion, PhotoAdjustments, PhotoDiagnostics } from '../types/photo.ts'
import { DEFAULT_ADJUSTMENTS } from '../types/photo.ts'

export const MAX_MASKS=4
export const MAX_REGIONS=4
export const LOCAL_CONTROLS: Record<LocalControl,{label:string;min:number;max:number;step:number;unit:string}>={
  exposure:{label:'Exposição',min:-1,max:1,step:.05,unit:'EV'},
  contrast:{label:'Contraste',min:-30,max:30,step:1,unit:''},
  highlights:{label:'Realces',min:-60,max:60,step:1,unit:''},
  shadows:{label:'Sombras',min:-60,max:60,step:1,unit:''},
  temperature:{label:'Temperatura',min:-500,max:500,step:10,unit:'K'},
  tint:{label:'Matiz',min:-25,max:25,step:1,unit:''},
  saturation:{label:'Saturação',min:-25,max:25,step:1,unit:''},
  vibrance:{label:'Vibrância',min:-25,max:25,step:1,unit:''},
  sharpness:{label:'Nitidez',min:0,max:40,step:1,unit:''},
  noise_reduction:{label:'Redução de ruído',min:0,max:60,step:1,unit:''}
}
export const MASK_NAMES:Record<MaskKind,string>={region:'Região radial',shadows:'Sombras',highlights:'Realces','warm-colors':'Tons quentes'}
const keys=Object.keys(LOCAL_CONTROLS) as LocalControl[]
const clamp=(v:number,min=0,max=1)=>Math.max(min,Math.min(max,v))
const isNumber=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
const numberOr=(v:unknown,fallback:number,min:number,max:number)=>isNumber(v)?clamp(v,min,max):fallback
const isRecord=(x:unknown):x is Record<string,unknown>=>Boolean(x&&typeof x==='object'&&!Array.isArray(x))

export function normalizeRegion(raw:unknown):MaskRegion|null{
  if(!isRecord(raw)||![raw.cx,raw.cy,raw.rx,raw.ry].every(isNumber))return null
  return {cx:clamp(raw.cx as number),cy:clamp(raw.cy as number),rx:clamp(raw.rx as number,.02,1),ry:clamp(raw.ry as number,.02,1)}
}
export function normalizeLocalEdits(raw:unknown,automatic=false):LocalEdits{
  if(!isRecord(raw))return {}
  const edits:LocalEdits={}
  // Automatic deltas are far gentler than manual changes.
  const autoCaps:Record<LocalControl,number>={exposure:.35,contrast:8,highlights:18,shadows:18,temperature:150,tint:6,saturation:5,vibrance:6,sharpness:10,noise_reduction:20}
  for(const k of keys){
    const value=raw[k]
    if(!isNumber(value))continue
    const bounds=LOCAL_CONTROLS[k],cap=autoCaps[k]
    edits[k]=clamp(value,automatic?Math.max(bounds.min,-cap):bounds.min,automatic?Math.min(bounds.max,cap):bounds.max)
  }
  return edits
}
export function normalizeMasks(raw:unknown):LocalMask[]{
  if(!Array.isArray(raw))return []
  const masks:LocalMask[]=[],ids=new Set<string>()
  for(const value of raw.slice(0,MAX_MASKS)){
    if(!isRecord(value)||typeof value.kind!=='string'||!Object.hasOwn(MASK_NAMES,value.kind))continue
    const kind=value.kind as MaskKind
    const regions=Array.isArray(value.regions)?value.regions.slice(0,MAX_REGIONS).map(normalizeRegion).filter((r):r is MaskRegion=>!!r):[]
    if(kind==='region'&&!regions.length)continue
    let id=typeof value.id==='string'?value.id.slice(0,100):'mask-'+masks.length
    if(ids.has(id))id='mask-'+masks.length
    while(ids.has(id))id+='-'
    ids.add(id)
    masks.push({id,kind,label:typeof value.label==='string'?value.label.slice(0,60):MASK_NAMES[kind],enabled:value.enabled!==false,invert:value.invert===true,opacity:numberOr(value.opacity,100,0,100),feather:numberOr(value.feather,65,10,100),regions:kind==='region'?regions:[],edits:normalizeLocalEdits(value.edits),origin:value.origin==='gemini'?'gemini':'manual'})
  }
  return masks
}
/** Gemini provides coarse boxes, never a claimed pixel-accurate segmentation. */
export function parseGeminiMasks(raw:unknown):LocalMask[]{
  if(!isRecord(raw)||!Array.isArray(raw.boxes))return []
  const regions:MaskRegion[]=[]
  for(const box of raw.boxes.slice(0,MAX_REGIONS)){
    if(!Array.isArray(box)||box.length!==4||!box.every(isNumber))continue
    const [t,l,b,r]=box
    if(t<0||l<0||b>1000||r>1000||b-t<40||r-l<40||(b-t>985&&r-l>985))continue
    regions.push({cx:(l+r)/2000,cy:(t+b)/2000,rx:(r-l)/2000,ry:(b-t)/2000})
  }
  if(!regions.length)return []
  const masks:LocalMask[]=[]
  for(const [id,label,invert,rawEdits] of [['gemini-subject','Assunto · Gemini',false,raw.subject_edit],['gemini-background','Fundo · Gemini',true,raw.background_edit]] as const){
    const edits=normalizeLocalEdits(rawEdits,true)
    // Never auto-brighten an entire background aggressively; nothing is generated.
    if(!Object.values(edits).some(v=>v!==0))continue
    masks.push({id,label,kind:'region',enabled:true,invert,regions:regions.map(r=>({...r})),opacity:80,feather:55,origin:'gemini',edits})
  }
  return masks
}
export function scaleSuggestedMasks(analysis:AIAnalysisResult,intensity:number):LocalMask[]{
  if(analysis.simulated)return []
  const factor=clamp(Number.isFinite(intensity)?intensity/100:.85)
  return normalizeMasks(analysis.suggestedMasks).filter(m=>m.origin==='gemini').map(m=>({...m,opacity:Math.round(m.opacity*factor)})).filter(m=>m.opacity>0)
}
export function hasLocalEffect(mask:LocalMask){return mask.enabled&&mask.opacity>0&&Object.values(mask.edits).some(v=>v!==0)}
export function activeMasks(a:PhotoAdjustments){return normalizeMasks(a.masks).filter(hasLocalEffect)}
export function localAdjustment(mask:LocalMask):PhotoAdjustments{return {...DEFAULT_ADJUSTMENTS,...mask.edits}}
export function createMask(kind:MaskKind,id:string):LocalMask{
  return {id,kind,label:MASK_NAMES[kind],enabled:true,invert:false,opacity:100,feather:65,regions:kind==='region'?[{cx:.5,cy:.5,rx:.3,ry:.36}]:[],edits:{},origin:'manual'}
}
const smooth=(a:number,b:number,x:number)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
/** Smooth spatial and tonal weights on original pixels. No identification of skin or people from color. */
export function maskWeight(mask:LocalMask,x:number,y:number,r:number,g:number,b:number,alpha=255):number{
  if(!mask.enabled||alpha===0||x<0||y<0||x>1||y>1)return 0
  const feather=mask.feather/100
  let weight=0
  if(mask.kind==='region'){
    for(const region of mask.regions){
      const distance=((x-region.cx)/region.rx)**2+((y-region.cy)/region.ry)**2
      weight=Math.max(weight,1-smooth((1-feather)**2,1,distance))
    }
  }else{
    const luma=(.2126*r+.7152*g+.0722*b)/255
    const transition=.12+.30*feather
    if(mask.kind==='shadows')weight=1-smooth(.33-transition/2,.33+transition/2,luma)
    else if(mask.kind==='highlights')weight=smooth(.72-transition/2,.72+transition/2,luma)
    else {
      // Warm chromatic hues, NOT skin segmentation; excludes grayscale and cold lights.
      const spread=(r-b)/255,hue=r>b?(g-b)/(r-b):0
      weight=r>=g&&g>=b?smooth(.025,.14,spread)*(1-smooth(.45,.85,spread))*
        smooth(.08,.30,hue)*(1-smooth(.64,.91,hue))*smooth(.06,.16,luma)*(1-smooth(.86,.98,luma)):0
    }
  }
  return (mask.invert?1-weight:weight)*mask.opacity/100
}
/** Normalized original coordinates after an optional centered rotation. */
export interface MaskSpace {width:number;height:number;sourceWidth?:number;sourceHeight?:number;rotation?:number;startY?:number}
export function maskCoordinateMapper(space:MaskSpace){
  const sw=space.sourceWidth??space.width,sh=space.sourceHeight??space.height
  const angle=(isNumber(space.rotation)?space.rotation:0)*Math.PI/180
  const cos=Math.cos(angle),sin=Math.sin(angle),start=space.startY??0
  if(Math.abs(angle)<1e-8)return (col:number,row:number):[number,number]=>[(col+.5)/sw,(row+start+.5)/sh]
  return (col:number,row:number):[number,number]=>{
    const dx=col+.5-space.width/2,dy=row+start+.5-space.height/2
    return [(cos*dx+sin*dy)/sw+.5,(-sin*dx+cos*dy)/sh+.5]
  }
}

/** Optional suggestions based on pixel statistics; only offered as reviewable tonal masks. */
export function suggestTonalMasks(d:PhotoDiagnostics|undefined,style?:string):LocalMask[]{
  if(!d)return []
  const result:LocalMask[]=[]
  // Avoid lifting intentional low-key/stage scenes with strong contrast or vivid light.
  const darkIntent=(style==='stage'||style==='night')&&(d.chroma>.20||d.p95>195)
  if(d.shadowRatio>.25&&d.p50<110&&!darkIntent){
    result.push({...createMask('shadows','tonal-shadow'),label:'Recuperar sombras · local',opacity:75,edits:{shadows:12,noise_reduction:12}})
  }
  if(d.highlightRatio>.10||d.clippedRatio>.025){
    result.push({...createMask('highlights','tonal-highlights'),label:'Proteger realces · local',opacity:80,edits:{highlights:-15}})
  }
  return result
}
export function selectMasksForAutomaticEdit(existing:PhotoAdjustments,analysis:AIAnalysisResult,enabled:boolean|undefined):LocalMask[]{
  const previous=normalizeMasks(existing.masks)
  // Existing manually edited layers always take priority, even over a new Gemini suggestion.
  return previous.length?previous:enabled&&!analysis.simulated?normalizeMasks(analysis.suggestedMasks).filter(m=>m.origin==='gemini'):[]
}
