import type { DevelopEffects } from './developEffects.ts'
import { limit,smooth } from './developEffects.ts'
import type { MaskSpace } from './localMasks.ts'
import { HSL_BANDS } from '../../shared/advancedColor.js'

const lum=(r:number,g:number,b:number)=>.2126*r+.7152*g+.0722*b
const wrap=(h:number)=>((h%360)+360)%360
const hue=(r:number,g:number,b:number)=>{
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b),delta=hi-lo
  return !delta?0:wrap((hi===r?(g-b)/delta:hi===g?(b-r)/delta+2:(r-g)/delta+4)*60)
}
const fit=(data:Uint8ClampedArray,i:number,y:number,dr:number,dg:number,db:number)=>{
  y=limit(y,0,255)
  const hi=Math.max(dr,dg,db),lo=Math.min(dr,dg,db),scale=Math.min(1,hi>0?(255-y)/hi:1,lo<0?-y/lo:1)
  data[i]=y+dr*scale;data[i+1]=y+dg*scale;data[i+2]=y+db*scale
}
const distance=(a:number,b:number)=>Math.min(Math.abs(a-b),360-Math.abs(a-b))
const bandCenters=[0,30,60,120,180,240,280,320,360]
function bwMix(d:DevelopEffects,h:number){
  let i=0
  while(i<7&&h>=bandCenters[i+1])i++
  const a=d.bwMix?.[HSL_BANDS[i]]??0,b=d.bwMix?.[HSL_BANDS[(i+1)%8]]??0
  const t=smooth((h-bandCenters[i])/(bandCenters[i+1]-bandCenters[i]))
  return (a+(b-a)*t)/100
}
/** Independent sRGB primary calibration approximation. No Adobe camera profile is synthesized. */
export function applyDevelopCalibration(data:Uint8ClampedArray,d:DevelopEffects){
  const values=[d.redHue,d.redSat,d.greenHue,d.greenSat,d.blueHue,d.blueSat,d.shadowTint]
  if(!values.some(Boolean))return
  // Construct a hue sector rotation of the chroma plane. A lookup table
  // avoids repeated trigonometry; neutral colors remain neutral except shadow tint.
  const table=Array.from({length:360},(_,h)=>{
    const weights=[0,120,240].map(c=>Math.max(0,1-distance(h,c)/120)),sum=weights.reduce((a,b)=>a+b,0)||1
    const shift=weights.reduce((n,w,i)=>n+w*([d.redHue,d.greenHue,d.blueHue][i]??0),0)/sum*.35*Math.PI/180
    const sat=1+weights.reduce((n,w,i)=>n+w*([d.redSat,d.greenSat,d.blueSat][i]??0),0)/sum*.006
    return [Math.cos(shift)*sat,Math.sin(shift)*sat]
  })
  for(let i=0;i<data.length;i+=4){
    if(!data[i+3])continue
    const r=data[i],g=data[i+1],b=data[i+2],y=lum(r,g,b),h=hue(r,g,b),idx=Math.floor(h),t=h-idx
    const [a,s]=table[idx],[an,sn]=table[(idx+1)%360],cos=a+(an-a)*t,sin=s+(sn-s)*t
    // Rotate two opponent axes, then recover green from fixed luminance.
    const u=(r-y),v=(b-y),dr=u*cos-v*sin,db=u*sin+v*cos
    const tint=(d.shadowTint??0)*.12*(1-y/255)**2
    fit(data,i,y,dr+tint,-(.2126*(dr+tint)+.0722*(db+tint))/.7152,db+tint)
  }
}
/** Parametric curve and dehaze are deliberately bounded smooth global approximations. */
export function applyDevelopTone(data:Uint8ClampedArray,d:DevelopEffects){
  const haze=(d.dehaze??0)/100,p=[d.parametricShadows??0,d.parametricDarks??0,d.parametricLights??0,d.parametricHighlights??0].map(v=>v/100)
  if(!haze&&!p.some(Boolean))return
  const centers=[0,limit((d.shadowSplit??25)/100,.02,.96),limit((d.midtoneSplit??50)/100,.03,.97),limit((d.highlightSplit??75)/100,.04,.98),1]
  for(let i=1;i<centers.length-1;i++)centers[i]=Math.max(centers[i],centers[i-1]+.01)
  const table=Float64Array.from({length:256},(_,i)=>{
    const t=i/255
    const weights=p.map((_,j)=>Math.exp(-((t-(centers[j]+centers[j+1])/2)**2)/(2*.15**2)))
    const param=p.reduce((n,v,j)=>n+v*weights[j],0)/Math.max(1,weights.reduce((n,w)=>n+w,0))
    const delta=param*.50*t*(1-t)+(haze*.7*(t-.55)*t*(1-t))
    return limit(t+delta)*255
  })
  for(let i=0;i<data.length;i+=4){
    if(!data[i+3])continue
    const r=data[i],g=data[i+1],b=data[i+2],y=lum(r,g,b),j=Math.min(254,Math.floor(y)),target=table[j]+(table[j+1]-table[j])*(y-j),scale=1+haze*.25
    fit(data,i,target,(r-y)*scale,(g-y)*scale,(b-y)*scale)
  }
}
/** Lightroom saturation is applied after hue adjustments so -100 actually reaches monochrome. */
export function applyDevelopSaturation(data:Uint8ClampedArray,d:DevelopEffects,saturation:number){
  const full=d.fullSaturation?limit(saturation/50,-1,1):0
  if(!full&&!d.monochrome)return
  const gray=d.monochrome||full===-1
  for(let i=0;i<data.length;i+=4){
    if(!data[i+3])continue
    const r=data[i],g=data[i+1],b=data[i+2],y=lum(r,g,b)
    if(gray){
      const mix=d.monochrome?bwMix(d,hue(r,g,b)):0
      const target=y+mix*Math.min(y,255-y)*.65*(Math.max(r,g,b)-Math.min(r,g,b))/255
      fit(data,i,target,0,0,0)
    }else fit(data,i,y,(r-y)*(1+full),(g-y)*(1+full),(b-y)*(1+full))
  }
}
const offsets=(w:number,r:number)=>[-r,r,-w*r,w*r,-w*r-r,-w*r+r,w*r-r,w*r+r].map(v=>4*v)
/** Multi-scale luma details; preserve chroma and limit halo amplitude. */
export function applyLocalPresence(data:Uint8ClampedArray,w:number,h:number,amount:number,radius:number,kind:'texture'|'clarity'|'sharp',masking=0,detail=25){
  const outer=Math.max(1,Math.ceil(radius)),inner=Math.max(1,Math.floor(radius)),fraction=radius<1?0:radius-inner
  if(!amount||w<=outer*2||h<=outer*2)return
  const src=data.slice(),near=offsets(w,inner),far=inner!==outer?offsets(w,outer):near,strength=amount/100*Math.min(1,radius)
  for(let y=outer;y<h-outer;y++)for(let x=outer;x<w-outer;x++){
    const i=(y*w+x)*4
    if(src[i+3]!==255)continue
    const l=lum(src[i],src[i+1],src[i+2])
    let total=0,count=0
    for(let n=0;n<near.length;n++){
      const j=i+near[n],k=i+far[n]
      if(src[j+3]!==255||src[k+3]!==255)continue
      total+=lum(src[j],src[j+1],src[j+2])*(1-fraction)+lum(src[k],src[k+1],src[k+2])*fraction;count++
    }
    if(!count)continue
    const diff=l-total/count,abs=Math.abs(diff),limitDelta=kind==='clarity'?24:kind==='texture'?16:16
    const gated=kind==='sharp'?Math.max(0,abs-(1+masking*.12)):(kind==='texture'?Math.max(0,abs-.7):abs)
    const intensity=kind==='sharp'?(.60+detail*.008):kind==='clarity'?1.25:1
    const mid=kind==='clarity'?.25+.75*4*(l/255)*(1-l/255):1
    const delta=Math.sign(diff)*(limitDelta*gated/(limitDelta+gated))*strength*intensity*mid
    fit(data,i,l+delta,src[i]-l,src[i+1]-l,src[i+2]-l)
  }
}
/** Separate edge-aware chromatic cleanup, independent of luminance smoothing. */
export function applyColorNoise(data:Uint8ClampedArray,w:number,h:number,d:DevelopEffects){
  const strength=(d.colorNoise??0)/100
  if(!strength||w<3||h<3)return
  const src=data.slice(),near=offsets(w,1),t=12+(d.colorNoiseSmoothness??50)*.45,detail=(d.colorNoiseDetail??50)/100
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=(y*w+x)*4
    if(src[i+3]!==255)continue
    const l=lum(src[i],src[i+1],src[i+2]),u=src[i]-l,v=src[i+2]-l
    let su=u,sv=v,sum=1
    for(const dx of near){const j=i+dx;if(src[j+3]!==255)continue;const lj=lum(src[j],src[j+1],src[j+2]),uj=src[j]-lj,vj=src[j+2]-lj
      const k=Math.max(0,1-Math.abs(l-lj)/t)*Math.max(0,1-Math.max(Math.abs(u-uj),Math.abs(v-vj))/(t*(2-detail)))
      su+=uj*k;sv+=vj*k;sum+=k
    }
    const dr=u+(su/sum-u)*strength,db=v+(sv/sum-v)*strength
    fit(data,i,l,dr,-(.2126*dr+.0722*db)/.7152,db)
  }
}
function hash(x:number,y:number){
  let n=Math.imul(x+17,0x45d9f3b)^Math.imul(y+41,0x27d4eb2d)
  n=Math.imul(n^(n>>>16),0x45d9f3b);return ((n^(n>>>16))>>>0)/4294967295
}
/** Position-dependent effects receive full-frame coordinates so band boundaries are seamless. */
export function applyDevelopFinish(data:Uint8ClampedArray,w:number,h:number,d:DevelopEffects,space:MaskSpace){
  const v=d.vignette??0,p=d.postVignette??0,grain=d.grain??0
  if(!v&&!p&&!grain)return
  const mid=limit((d.vignetteMidpoint??50)/100*.85,.04,.85),pmid=limit((d.postMidpoint??50)/100*.85,.04,.85)
  const feather=Math.max(.08,(d.postFeather??50)/100)
  const grainBlock=Math.max(1,Math.round(1+(d.grainSize??25)/24)),rough=(d.grainRoughness??50)/100
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4
    if(!data[i+3])continue
    const yy=y+(space.startY??0),nx=(x+.5)/space.width*2-1,ny=(yy+.5)/space.height*2-1,dist=Math.hypot(nx,ny)/Math.SQRT2
    const edge=smooth((dist-mid)/(1-mid)),post=smooth((dist-pmid)/Math.max(.08,(1-pmid)*feather))
    const r=data[i],g=data[i+1],b=data[i+2],l=lum(r,g,b)
    // Lens vignette is a radial exposure correction, not a white haze.
    // Keep black black; reserve the stylized post-crop effect for its own control.
    const lensGain=2**(v/100*edge*1.6),lens=l*lensGain
    const lensY=lens>l?l+(255-l)*(1-Math.exp(-(lens-l)/Math.max(1,255-l))):lens
    const postAmount=p/100*post
    const delta=lensY-l+postAmount*(postAmount<0?lensY:255-lensY)*.60
    const noise=(hash(Math.floor(x/grainBlock),Math.floor(yy/grainBlock))*(1-rough)+hash(x,yy)*rough-.5)*grain*.35*(.25+.75*4*l/255*(1-l/255))
    fit(data,i,l+delta+noise,r-l,g-l,b-l)
  }
}
