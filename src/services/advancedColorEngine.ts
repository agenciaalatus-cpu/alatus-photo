import { pointCurveIdentity,samplePointCurve,type CurvePoint,type DevelopEffects } from './developEffects.ts'
import type { AdvancedColor } from '../types/photo.ts'
import { CURVE_INPUTS, HSL_BANDS, GRADE_ZONES, hasAdvancedColor, normalizeAdvancedColor } from '../../shared/advancedColor.js'

const clamp=(v:number,min=0,max=1)=>Math.max(min,Math.min(max,v))
const luminance=(r:number,g:number,b:number)=>.2126*r+.7152*g+.0722*b
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const smooth=(v:number)=>{const t=clamp(v);return t*t*(3-2*t)}
const wrap=(h:number)=>((h%360)+360)%360

/** Monotone cubic interpolation: no overshoot even for flat or extreme points. */
export function sampleToneCurve(points:readonly number[],input:number){
  const x=clamp(input)*4, i=Math.min(3,Math.floor(x)),t=x-i
  const y=points.map(v=>v/100)
  const slopes=y.slice(1).map((v,j)=>v-y[j])
  const tangent=(j:number)=>{
    if(j===0)return slopes[0]
    if(j===4)return slopes[3]
    const a=slopes[j-1],b=slopes[j]
    return a*b<=0?0:2*a*b/(a+b)
  }
  const t2=t*t,t3=t2*t
  return clamp((2*t3-3*t2+1)*y[i]+(t3-2*t2+t)*tangent(i)+(-2*t3+3*t2)*y[i+1]+(t3-t2)*tangent(i+1),y[i],y[i+1])
}
const TABLE_SIZE=1024
const curveTable=(points:number[])=>{
  if(points.every((v,i)=>v===CURVE_INPUTS[i]))return undefined
  return Float64Array.from({length:TABLE_SIZE+1},(_,i)=>sampleToneCurve(points,i/TABLE_SIZE))
}
const importedCurveTable=(points:CurvePoint[]|undefined,fallback:number[])=>points
  ?pointCurveIdentity(points)?undefined:Float64Array.from({length:TABLE_SIZE+1},(_,i)=>samplePointCurve(points,i/TABLE_SIZE))
  :curveTable(fallback)
function lookup(table:Float64Array|undefined,v:number){
  if(!table)return v
  const x=clamp(v)*TABLE_SIZE,i=Math.min(TABLE_SIZE-1,Math.floor(x))
  return mix(table[i],table[i+1],x-i)
}
type RGB=[number,number,number]
/** Fit chroma into sRGB at a target luma without hard channel clipping. */
function chromaAt(r:number,g:number,b:number,y:number):RGB{
  const old=luminance(r,g,b), dr=r-old,dg=g-old,db=b-old, hi=Math.max(dr,dg,db),lo=Math.min(dr,dg,db)
  const fit=Math.min(1,hi>0?(1-y)/hi:1,lo<0?-y/lo:1)
  return [y+dr*fit,y+dg*fit,y+db*fit]
}
function rgbToHsl(r:number,g:number,b:number):RGB{
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo,l=(hi+lo)/2
  if(d<1e-8)return [0,0,l]
  const h=hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4
  return [wrap(h*60),d/(1-Math.abs(2*l-1)),l]
}
function hslToRgb(h:number,s:number,l:number):RGB{
  const c=(1-Math.abs(2*l-1))*s, h6=wrap(h)/60, x=c*(1-Math.abs(h6%2-1)),m=l-c/2
  const rgb=h6<1?[c,x,0]:h6<2?[x,c,0]:h6<3?[0,c,x]:h6<4?[0,x,c]:h6<5?[x,0,c]:[c,0,x]
  return [rgb[0]+m,rgb[1]+m,rgb[2]+m]
}
const centers=[0,30,60,120,180,240,280,320,360]
/** Nearby hue bands crossfade smoothly, including the 360°/0° seam. */
export function hslAt(a:AdvancedColor,h:number){
  h=wrap(h)
  let i=0
  while(i<7&&h>=centers[i+1])i++
  const left=a.hsl[HSL_BANDS[i]],right=a.hsl[HSL_BANDS[(i+1)%8]],t=smooth((h-centers[i])/(centers[i+1]-centers[i]))
  return {hue:mix(left.hue,right.hue,t),saturation:mix(left.saturation,right.saturation,t),luminance:mix(left.luminance,right.luminance,t)}
}
/** Chromatic approximation only; no face recognition, no skin lightening or smoothing. */
export function warmProtectionWeight(h:number,s:number){
  const distance=Math.min(Math.abs(h-28),360-Math.abs(h-28))
  return smooth(1-distance/34)*smooth(s/.16)*smooth((.96-s)/.36)
}

export function applyAdvancedColor(data:Uint8ClampedArray,raw:unknown,d:DevelopEffects={}):void{
  if(!hasAdvancedColor(raw)&&!Object.values(d.pointCurves??{}).some(p=>!pointCurveIdentity(p))&&!d.globalSat&&!d.globalLum)return
  const a=normalizeAdvancedColor(raw)
  const master=importedCurveTable(d.pointCurves?.rgb,a.curves.rgb),rt=importedCurveTable(d.pointCurves?.red,a.curves.red),gt=importedCurveTable(d.pointCurves?.green,a.curves.green),bt=importedCurveTable(d.pointCurves?.blue,a.curves.blue)
  const hslActive=HSL_BANDS.some(k=>Object.values(a.hsl[k]).some(v=>v!==0))
  const gradeActive=GRADE_ZONES.some(k=>a.grading[k].saturation||a.grading[k].luminance)||Boolean(d.globalSat||d.globalLum)
  const protection=a.skinProtection/100
  const grade=GRADE_ZONES.map(k=>{
    const v=a.grading[k],rgb=hslToRgb(v.hue,1,.5),y=luminance(...rgb)
    return {r:(rgb[0]-y)*v.saturation/100*.24,g:(rgb[1]-y)*v.saturation/100*.24,b:(rgb[2]-y)*v.saturation/100*.24,l:v.luminance/100*.16}
  })
  const global=hslToRgb(d.globalHue??0,1,.5),globalY=luminance(...global),globalS=(d.globalSat??0)/100*.24,globalL=(d.globalLum??0)/100*.16
  // Precompute HSL blending once per band, interpolate lookup in hot loop.
  const hueTable=hslActive?Array.from({length:361},(_,h)=>hslAt(a,h)):null
  for(let i=0;i<data.length;i+=4){
    if(!data[i+3])continue
    let r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255
    if(master)[r,g,b]=chromaAt(r,g,b,lookup(master,luminance(r,g,b)))
    const baseR=r,baseG=g,baseB=b
    let keep=0
    if(protection&&(rt||gt||bt||hslActive||gradeActive)){
      const [h,s]=rgbToHsl(r,g,b)
      keep=protection*warmProtectionWeight(h,s)
    }
    if(rt||gt||bt){r=lookup(rt,r);g=lookup(gt,g);b=lookup(bt,b)}
    if(hueTable){
      const [h,s,l]=rgbToHsl(r,g,b)
      if(s>1e-6){
        const index=Math.floor(h),t=h-index,left=hueTable[index],right=hueTable[index+1]
        const shift=mix(left.hue,right.hue,t)
        const sat=mix(left.saturation,right.saturation,t)/100
        const light=mix(left.luminance,right.luminance,t)/100
        // Hue and luminance effects fade near neutral; no tint on gray backgrounds.
        // HSL saturation alone is unstable for almost-black pixels: very
        // small RGB differences can report high relative saturation. Fade
        // by absolute RGB chroma too, avoiding mottled neutral shadows.
        const chroma=smooth(s/.16)*smooth((Math.max(r,g,b)-Math.min(r,g,b))/.12)
        const nextS=clamp(s+(sat<0?s:Math.min(s,1-s))*sat)
        // A hue/saturation change must not accidentally change perceived
        // luminance (e.g. orange to yellow/green). Only the luminance slider does.
        const y=luminance(r,g,b)
        const target=clamp(y+light*chroma*.42*(light<0?y:1-y))
        const [cr,cg,cb]=hslToRgb(h+shift*chroma,nextS,l)
        ;[r,g,b]=chromaAt(cr,cg,cb,target)
      }
    }
    if(gradeActive){
      const y=luminance(r,g,b),balance=(d.gradeBalance??0)/100,split=clamp(.5-balance*.25,.2,.8),blend=(d.gradeBlending??50)/100
      let shadow=1-smooth(y/split),highlight=smooth((y-split)/(1-split))
      // With neutral 50 blending, match the legacy render. Higher blending extends each zone.
      if(blend>.5){const strength=(blend-.5)*.7;shadow+=strength*(1-shadow)*(1-y);highlight+=strength*(1-highlight)*y}
      if(blend<.5){const strength=(.5-blend)*.7;shadow*=1-strength*(1-shadow);highlight*=1-strength*(1-highlight)}
      const mid=Math.max(0,1-shadow-highlight),fade=4*y*(1-y)
      const [s,m,h]=grade
      const dR=(s.r*shadow+m.r*mid+h.r*highlight+(global[0]-globalY)*globalS)*fade
      const dG=(s.g*shadow+m.g*mid+h.g*highlight+(global[1]-globalY)*globalS)*fade
      const dB=(s.b*shadow+m.b*mid+h.b*highlight+(global[2]-globalY)*globalS)*fade
      const target=clamp(y+(s.l*shadow+m.l*mid+h.l*highlight+globalL)*fade)
      ;[r,g,b]=chromaAt(r+dR,g+dG,b+dB,target)
    }
    if(keep>0){
      const y=luminance(r,g,b)
      const [pr,pg,pb]=chromaAt(baseR,baseG,baseB,y)
      r=mix(r,pr,keep);g=mix(g,pg,keep);b=mix(b,pb,keep)
    }
    data[i]=r*255;data[i+1]=g*255;data[i+2]=b*255
  }
}
