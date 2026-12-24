import type { PhotoAdjustments } from '../types/photo.ts'
import { activeMasks, localAdjustment, maskCoordinateMapper, maskWeight, type MaskSpace } from './localMasks.ts'
import { processPhotographicPixels } from './photographicEngine.ts'

/** Total sequential neighborhood radius. Halo covers global and every local pass. */
export function processingHalo(adjustments:PhotoAdjustments):number{
  const radius=(a:PhotoAdjustments)=>Number(Number.isFinite(a.noise_reduction)&&a.noise_reduction>0)+Number(Number.isFinite(a.sharpness)&&a.sharpness>0)
  return radius(adjustments)+activeMasks(adjustments).reduce((sum,m)=>sum+radius(localAdjustment(m)),0)
}
export function processSelectivePixels(data:Uint8ClampedArray,width:number,height:number,adjustments:PhotoAdjustments,space:MaskSpace={width,height}){
  const masks=activeMasks(adjustments)
  if(!masks.length){processPhotographicPixels(data,width,height,adjustments);return}
  const guide=data.slice()
  processPhotographicPixels(data,width,height,adjustments)
  const coordinate=maskCoordinateMapper(space)
  // Sequential compositing: each mask sees previous edits, while its weights remain on the original.
  for(const mask of masks){
    const local=data.slice()
    processPhotographicPixels(local,width,height,localAdjustment(mask))
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=(y*width+x)*4
      if(!guide[i+3])continue
      const [nx,ny]=coordinate(x,y)
      const weight=maskWeight(mask,nx,ny,guide[i],guide[i+1],guide[i+2],guide[i+3])
      if(weight<=0)continue
      for(let c=0;c<3;c++)data[i+c]+=(local[i+c]-data[i+c])*weight
    }
  }
}
