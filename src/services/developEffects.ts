import type { CurveChannel, HslBand } from '../types/photo.ts'
import { CURVE_CHANNELS,HSL_BANDS } from '../../shared/advancedColor.js'

/** Optional, explicitly authored controls; old sessions retain the original rendering. */
export const DEVELOP_BOUNDS={
  texture:[-100,100],clarity:[-100,100],dehaze:[-100,100],
  vignette:[-100,100],vignetteMidpoint:[0,100],postVignette:[-100,100],postMidpoint:[0,100],postFeather:[0,100],
  grain:[0,100],grainSize:[0,100],grainRoughness:[0,100],
  redHue:[-100,100],redSat:[-100,100],greenHue:[-100,100],greenSat:[-100,100],blueHue:[-100,100],blueSat:[-100,100],shadowTint:[-100,100],
  parametricShadows:[-100,100],parametricDarks:[-100,100],parametricLights:[-100,100],parametricHighlights:[-100,100],
  shadowSplit:[0,100],midtoneSplit:[0,100],highlightSplit:[0,100],
  gradeBalance:[-100,100],gradeBlending:[0,100],globalHue:[0,359],globalSat:[0,100],globalLum:[-100,100],
  sharpenRadius:[.5,3],sharpenDetail:[0,100],sharpenMasking:[0,100],
  luminanceDetail:[0,100],luminanceContrast:[0,100],colorNoise:[0,100],colorNoiseDetail:[0,100],colorNoiseSmoothness:[0,100],
} as const
export type DevelopKey=keyof typeof DEVELOP_BOUNDS
export type CurvePoint=[number,number]
export type DevelopEffects=Partial<Record<DevelopKey,number>> & {
  pointCurves?:Partial<Record<CurveChannel,CurvePoint[]>>
  fullSaturation?:boolean
  monochrome?:boolean
  bwMix?:Partial<Record<HslBand,number>>
}
export const DEVELOP_KEYS=Object.keys(DEVELOP_BOUNDS) as DevelopKey[]
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
export const limit=(v:number,min=0,max=1)=>Math.max(min,Math.min(max,v))
export const smooth=(v:number)=>{const t=limit(v);return t*t*(3-2*t)}
export function normalizePointCurve(raw:unknown):CurvePoint[]|undefined{
  if(!Array.isArray(raw)||raw.length<2||raw.length>128)return
  const result:CurvePoint[]=[]
  for(const p of raw){
    if(!Array.isArray(p)||p.length!==2||!p.every(finite)||p.some(v=>v<0||v>255)||result.length&&p[0]<=result.at(-1)![0])return
    result.push([p[0],p[1]])
  }
  return result
}
export function parseDevelop(raw:unknown):DevelopEffects{
  const out:DevelopEffects={}
  if(!record(raw))return out
  for(const k of DEVELOP_KEYS){const v=raw[k];if(finite(v)){const [min,max]=DEVELOP_BOUNDS[k];out[k]=Math.round(limit(v,min,max)*(k==='sharpenRadius'?10:1))/(k==='sharpenRadius'?10:1)}}
  for(const k of ['fullSaturation','monochrome'] as const)if(typeof raw[k]==='boolean')out[k]=raw[k]
  if(record(raw.pointCurves)){const curves:NonNullable<DevelopEffects['pointCurves']>={};for(const k of CURVE_CHANNELS){const p=normalizePointCurve(raw.pointCurves[k]);if(p)curves[k]=p}if(Object.keys(curves).length)out.pointCurves=curves}
  if(record(raw.bwMix)){const mix:NonNullable<DevelopEffects['bwMix']>={};for(const k of HSL_BANDS){const v=raw.bwMix[k];if(finite(v))mix[k]=Math.round(limit(v,-100,100))}if(Object.keys(mix).length)out.bwMix=mix}
  return out
}
export function mergeDevelop(current:unknown,patch:unknown,changedCurves:readonly CurveChannel[]=[]):DevelopEffects|undefined{
  const a=parseDevelop(current),b=parseDevelop(patch),out={...a,...b}
  const curves={...a.pointCurves}
  for(const k of changedCurves)delete curves[k]
  Object.assign(curves,b.pointCurves)
  if(Object.keys(curves).length)out.pointCurves=curves;else delete out.pointCurves
  if(a.bwMix||b.bwMix)out.bwMix={...a.bwMix,...b.bwMix}
  return Object.keys(out).length?parseDevelop(out):undefined
}
export const pointCurveIdentity=(p:CurvePoint[])=>p[0][0]===0&&p.at(-1)![0]===255&&p.every(([x,y])=>x===y)
/** Shape-preserving Hermite interpolation at the original input coordinates.
 * Allows nonmonotone artistic curves without introducing overshoot in a segment. */
export function samplePointCurve(points:readonly CurvePoint[],input:number){
  const x=limit(input)*255
  if(x<=points[0][0])return points[0][1]/255
  const end=points.length-1
  if(x>=points[end][0])return points[end][1]/255
  let i=0
  while(i<end-1&&x>points[i+1][0])i++
  const slope=(j:number)=>(points[j+1][1]-points[j][1])/(points[j+1][0]-points[j][0])
  const tangent=(j:number)=>{
    if(j===0)return slope(0)
    if(j===end)return slope(end-1)
    const a=slope(j-1),b=slope(j)
    if(a*b<=0)return 0
    const w1=2*(points[j+1][0]-points[j][0])+(points[j][0]-points[j-1][0])
    const w2=(points[j+1][0]-points[j][0])+2*(points[j][0]-points[j-1][0])
    return (w1+w2)/(w1/a+w2/b)
  }
  const [x0,y0]=points[i],[x1,y1]=points[i+1],h=x1-x0,t=(x-x0)/h,t2=t*t,t3=t2*t
  return limit((2*t3-3*t2+1)*y0+(t3-2*t2+t)*h*tangent(i)+(-2*t3+3*t2)*y1+(t3-t2)*h*tangent(i+1),Math.min(y0,y1),Math.max(y0,y1))/255
}
export function hasDevelopPixels(raw:unknown){
  const d=parseDevelop(raw)
  return Boolean(d.monochrome||Object.values(d.pointCurves??{}).some(p=>!pointCurveIdentity(p))||[
    d.texture,d.clarity,d.dehaze,d.vignette,d.postVignette,d.grain,d.redHue,d.redSat,d.greenHue,d.greenSat,d.blueHue,d.blueSat,d.shadowTint,
    d.parametricShadows,d.parametricDarks,d.parametricLights,d.parametricHighlights,d.globalSat,d.globalLum,d.colorNoise
  ].some(v=>v))
}
/** Spatial passes use cumulative halos, including full resolution and preview. */
export function developHalo(d:DevelopEffects){
  return (d.texture?2:0)+(d.clarity?6:0)+(d.colorNoise?1:0)
}
