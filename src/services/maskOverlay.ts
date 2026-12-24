import type { LocalMask } from '../types/photo.ts'
import { maskWeight } from './localMasks.ts'

/** Overlay uses the same weights as the real renderer, sampled from the original. */
export function renderMaskOverlay(source:HTMLImageElement,canvas:HTMLCanvasElement,mask:LocalMask,maxDimension=480){
  const w=source.naturalWidth||source.width,h=source.naturalHeight||source.height
  if(!w||!h)return
  const scale=Math.min(1,maxDimension/Math.max(w,h))
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale))
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)return
  ctx.drawImage(source,0,0,canvas.width,canvas.height)
  const visibleMask={...mask,enabled:true}
  const image=ctx.getImageData(0,0,canvas.width,canvas.height),data=image.data
  for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
    const i=(y*canvas.width+x)*4
    const weight=maskWeight(visibleMask,(x+.5)/canvas.width,(y+.5)/canvas.height,data[i],data[i+1],data[i+2],data[i+3])
    data[i]=255;data[i+1]=43;data[i+2]=71;data[i+3]=Math.round(135*weight)
  }
  ctx.putImageData(image,0,0)
}
