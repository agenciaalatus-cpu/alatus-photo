import type { AdvancedColor, PhotoAdjustments } from '../types/photo.ts'
import { normalizeAdvancedColor } from '../../shared/advancedColor.js'

export const COLOR_PRESETS_KEY='alatus-color-presets-v1'
export const MAX_COLOR_PRESETS=40
export interface ColorPreset{
  id:string
  name:string
  color:{contrast:number;saturation:number;vibrance:number;advancedColor:AdvancedColor}
}
const bound=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?Math.round(Math.max(-50,Math.min(50,v))):0
export function createColorPreset(id:string,name:string,adjustments:PhotoAdjustments):ColorPreset{
  return {id,name:name.trim().slice(0,60),color:{contrast:bound(adjustments.contrast),saturation:bound(adjustments.saturation),vibrance:bound(adjustments.vibrance),advancedColor:normalizeAdvancedColor(adjustments.advancedColor)}}
}
export function normalizeColorPresets(raw:unknown):ColorPreset[]{
  if(!Array.isArray(raw))return []
  const result:ColorPreset[]=[],seen=new Set<string>()
  for(const item of raw.slice(0,MAX_COLOR_PRESETS)){
    if(!item||typeof item!=='object'||typeof item.id!=='string'||!item.id.trim()||item.id.length>80||seen.has(item.id)||typeof item.name!=='string'||!item.name.trim()||!item.color||typeof item.color!=='object')continue
    seen.add(item.id)
    result.push(createColorPreset(item.id,item.name,item.color))
  }
  return result
}
export function loadColorPresets(storage?:Pick<Storage,'getItem'>):ColorPreset[]{
  try{return normalizeColorPresets(JSON.parse(storage?.getItem(COLOR_PRESETS_KEY)??'[]'))}catch{return []}
}
export function saveColorPresets(storage:Pick<Storage,'setItem'>,presets:ColorPreset[]):void{
  storage.setItem(COLOR_PRESETS_KEY,JSON.stringify(normalizeColorPresets(presets)))
}
/** Only stylistic controls: individual exposure, WB, geometry, details, masks and diagnostics untouched. */
export function applyColorPreset(preset:ColorPreset,target:PhotoAdjustments):PhotoAdjustments{
  return {...target,contrast:preset.color.contrast,saturation:preset.color.saturation,vibrance:preset.color.vibrance,advancedColor:normalizeAdvancedColor(preset.color.advancedColor)}
}
