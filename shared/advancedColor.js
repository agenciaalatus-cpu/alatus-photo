// One bounded schema for browser, storage and server prompts. All values are
// numeric; curves are five output percentages at fixed input positions 0/25/50/75/100.
/** @typedef {'rgb'|'red'|'green'|'blue'} CurveChannel */
/** @typedef {'red'|'orange'|'yellow'|'green'|'aqua'|'blue'|'purple'|'magenta'} HslBand */
/** @typedef {'shadows'|'midtones'|'highlights'} GradeZone */
/** @typedef {{hue:number,saturation:number,luminance:number}} ColorTriplet */
/** @typedef {{curves:Record<CurveChannel,number[]>,hsl:Record<HslBand,ColorTriplet>,grading:Record<GradeZone,ColorTriplet>,skinProtection:number}} AdvancedColor */
export const CURVE_CHANNELS = /** @type {const} */ (['rgb','red','green','blue'])
export const HSL_BANDS = /** @type {const} */ (['red','orange','yellow','green','aqua','blue','purple','magenta'])
export const GRADE_ZONES = /** @type {const} */ (['shadows','midtones','highlights'])
export const CURVE_INPUTS = [0,25,50,75,100]
const tripletKeys = /** @type {const} */ (['hue','saturation','luminance'])
const record = v => v!==null && typeof v==='object' && !Array.isArray(v)
const number = v => typeof v==='number' && Number.isFinite(v)
const cap=(v,min,max)=>Math.max(min,Math.min(max,v))
const int=(v,min,max)=>Math.round(cap(v,min,max))
const emptyTriplet=()=>({hue:0,saturation:0,luminance:0})

/** Only explicitly valid fields survive; malformed or absent optional fields never reset someone's edits. */
export function parseAdvancedPatch(raw) {
  const result={}
  if(!record(raw))return result
  if(record(raw.curves)){
    const curves={}
    for(const key of CURVE_CHANNELS){
      const v=raw.curves[key]
      if(Array.isArray(v)&&v.length===5&&Array.from(v).every(number)){
        const points=v.map(n=>int(n,0,100))
        for(let i=1;i<5;i++)points[i]=Math.max(points[i-1],points[i])
        curves[key]=points
      }
    }
    if(Object.keys(curves).length)result.curves=curves
  }
  for(const [group,keys] of [['hsl',HSL_BANDS],['grading',GRADE_ZONES]]){
    if(!record(raw[group]))continue
    const output={}
    for(const key of keys){
      if(!record(raw[group][key]))continue
      const fields={}
      for(const field of tripletKeys){
        const v=raw[group][key][field]
        if(number(v))fields[field]=field==='hue'?int(v,group==='hsl'?-60:0,group==='hsl'?60:359):int(v,field==='saturation'&&group==='grading'?0:-100,100)
      }
      if(Object.keys(fields).length)output[key]=fields
    }
    if(Object.keys(output).length)result[group]=output
  }
  if(number(raw.skinProtection))result.skinProtection=int(raw.skinProtection,0,100)
  return result
}

/** @returns {AdvancedColor} */
export function normalizeAdvancedColor(raw) {
  const patch=parseAdvancedPatch(raw)
  return {
    curves:Object.fromEntries(CURVE_CHANNELS.map(k=>[k,patch.curves?.[k]??[...CURVE_INPUTS]])),
    hsl:Object.fromEntries(HSL_BANDS.map(k=>[k,{...emptyTriplet(),...patch.hsl?.[k]}])),
    grading:Object.fromEntries(GRADE_ZONES.map(k=>[k,{...emptyTriplet(),...patch.grading?.[k]}])),
    skinProtection:patch.skinProtection??65
  }
}

/** @returns {AdvancedColor} */
export function mergeAdvancedPatch(current,raw) {
  const a=normalizeAdvancedColor(current),patch=parseAdvancedPatch(raw)
  for(const k of CURVE_CHANNELS)if(patch.curves?.[k])a.curves[k]=patch.curves[k]
  for(const k of HSL_BANDS)Object.assign(a.hsl[k],patch.hsl?.[k])
  for(const k of GRADE_ZONES)Object.assign(a.grading[k],patch.grading?.[k])
  if(patch.skinProtection!==undefined)a.skinProtection=patch.skinProtection
  return a
}
export const hasAdvancedPatch=raw=>Object.keys(parseAdvancedPatch(raw)).length>0
export function hasAdvancedColor(raw){
  if(!raw)return false
  const a=normalizeAdvancedColor(raw)
  return CURVE_CHANNELS.some(k=>a.curves[k].some((v,i)=>v!==CURVE_INPUTS[i]))||
    HSL_BANDS.some(k=>tripletKeys.some(f=>a.hsl[k][f]!==0))||
    GRADE_ZONES.some(k=>a.grading[k].saturation!==0||a.grading[k].luminance!==0)
}

/** Conservative automatic envelope, independent of manual range. No effect at 0%. */
export function calibrateAdvancedColor(raw,intensity=85,style='natural',people=false){
  if(!hasAdvancedPatch(raw))return undefined
  const a=normalizeAdvancedColor(raw),factor=cap(number(intensity)?intensity:85,0,100)/100
  const neutral=['neutral','product'].includes(style)
  for(const k of CURVE_CHANNELS){
    const limit=k==='rgb'?8:neutral?3:5
    a.curves[k]=a.curves[k].map((v,i)=>CURVE_INPUTS[i]+Math.round(cap(v-CURVE_INPUTS[i],-limit,limit)*factor))
  }
  for(const k of HSL_BANDS){
    const limit=neutral?6:(people&&['red','orange'].includes(k)?6:14)
    a.hsl[k]={hue:Math.round(cap(a.hsl[k].hue,-Math.min(10,limit),Math.min(10,limit))*factor),saturation:Math.round(cap(a.hsl[k].saturation,-limit,limit)*factor),luminance:Math.round(cap(a.hsl[k].luminance,-Math.min(10,limit),Math.min(10,limit))*factor)}
  }
  for(const k of GRADE_ZONES){
    a.grading[k].saturation=Math.round(cap(a.grading[k].saturation,0,neutral?4:people?10:18)*factor)
    a.grading[k].luminance=Math.round(cap(a.grading[k].luminance,-8,8)*factor)
  }
  if(people)a.skinProtection=Math.max(80,a.skinProtection)
  return hasAdvancedColor(a)?a:undefined
}
