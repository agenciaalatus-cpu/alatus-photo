import { parseDevelop,mergeDevelop,type DevelopEffects } from './developEffects.ts'
import type { AdvancedColor, CurveChannel, HslBand, GradeZone, ColorTriplet, PhotoAdjustments } from '../types/photo.ts'
import { SAFE_BOUNDS } from '../types/photo.ts'
import { hasAdvancedPatch,mergeAdvancedPatch,normalizeAdvancedColor,parseAdvancedPatch } from '../../shared/advancedColor.js'

export const COLOR_PRESETS_KEY='alatus-color-presets-v1'
export const MAX_COLOR_PRESETS=40
export const PRESET_GLOBAL_KEYS=['exposure','contrast','highlights','shadows','whites','blacks','saturation','vibrance','sharpness','noise_reduction'] as const
export type PresetGlobalKey=typeof PRESET_GLOBAL_KEYS[number]
export type PresetGlobal=Partial<Record<PresetGlobalKey,number>>
export interface AdvancedPresetPatch{curves?:Partial<Record<CurveChannel,number[]>>;hsl?:Partial<Record<HslBand,Partial<ColorTriplet>>>;grading?:Partial<Record<GradeZone,Partial<ColorTriplet>>>;skinProtection?:number}
export interface NativeColorPreset{
  id:string
  name:string
  color:{contrast:number;saturation:number;vibrance:number;advancedColor:AdvancedColor;develop?:DevelopEffects}
}
export interface LightroomColorPreset{
  id:string
  name:string
  source:'lightroom'
  basic:PresetGlobal
  advanced:AdvancedPresetPatch
  notes:string[]
  develop?:DevelopEffects
}
export type ColorPreset=NativeColorPreset|LightroomColorPreset
export const isLightroomPreset=(preset:ColorPreset):preset is LightroomColorPreset=>'source' in preset&&preset.source==='lightroom'
const bound=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?Math.round(Math.max(-50,Math.min(50,v))):0
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)
export function createColorPreset(id:string,name:string,adjustments:PhotoAdjustments):NativeColorPreset{
  const develop=parseDevelop(adjustments.develop)
  return {id,name:name.trim().slice(0,60),color:{...(Object.keys(develop).length?{develop}:{}),contrast:bound(adjustments.contrast),saturation:bound(adjustments.saturation),vibrance:bound(adjustments.vibrance),advancedColor:normalizeAdvancedColor(adjustments.advancedColor)}}
}
/** Partial imports never default missing fields to zero. */
export function normalizePresetGlobal(raw:unknown):PresetGlobal{
  const safe:PresetGlobal={}
  if(record(raw))for(const key of PRESET_GLOBAL_KEYS){
    const v=raw[key]
    if(typeof v!=='number'||!Number.isFinite(v))continue
    const b=SAFE_BOUNDS[key],c=Math.max(b.min,Math.min(b.max,v))
    safe[key]=key==='exposure'?Math.round(c*100)/100:Math.round(c)
  }
  return safe
}
export function createLightroomPreset(id:string,name:string,basic:unknown,advanced:unknown,notes:unknown=[],rawDevelop?:unknown):LightroomColorPreset{
  const develop=parseDevelop(rawDevelop)
  return {id,name:name.trim().slice(0,60),source:'lightroom',...(Object.keys(develop).length?{develop}:{}),basic:normalizePresetGlobal(basic),advanced:parseAdvancedPatch(advanced) as AdvancedPresetPatch,
    notes: Array.isArray(notes)?notes.filter((v):v is string=>typeof v==='string'&&Boolean(v.trim())).slice(0,20).map(v=>v.slice(0,420)):[]}
}
export function normalizeColorPresets(raw:unknown):ColorPreset[]{
  if(!Array.isArray(raw))return []
  const result:ColorPreset[]=[],seen=new Set<string>()
  for(const item of raw.slice(0,MAX_COLOR_PRESETS)){
    if(!record(item)||typeof item.id!=='string'||!item.id.trim()||item.id.length>80||seen.has(item.id)||typeof item.name!=='string'||!item.name.trim())continue
    if(item.source==='lightroom'){
      const p=createLightroomPreset(item.id,item.name,item.basic,item.advanced,item.notes,item.develop)
      if(!Object.keys(p.basic).length&&!hasAdvancedPatch(p.advanced)&&!Object.keys(p.develop??{}).length)continue
      result.push(p)
    }else if(item.source===undefined&&record(item.color)){
      result.push(createColorPreset(item.id,item.name,item.color as unknown as PhotoAdjustments))
    }else continue
    seen.add(item.id)
  }
  return result
}
export function loadColorPresets(storage?:Pick<Storage,'getItem'>):ColorPreset[]{
  try{return normalizeColorPresets(JSON.parse(storage?.getItem(COLOR_PRESETS_KEY)??'[]'))}catch{return []}
}
export function saveColorPresets(storage:Pick<Storage,'setItem'>,presets:ColorPreset[]):void{
  storage.setItem(COLOR_PRESETS_KEY,JSON.stringify(normalizeColorPresets(presets)))
}
/** Native presets remain style-only. Lightroom imports modify only compatible, explicitly specified controls. */
export function applyColorPreset(preset:ColorPreset,target:PhotoAdjustments):PhotoAdjustments{
  if(isLightroomPreset(preset)){
    const next={...target,...normalizePresetGlobal(preset.basic)}
    if(hasAdvancedPatch(preset.advanced))next.advancedColor=mergeAdvancedPatch(target.advancedColor,preset.advanced)
    const changedCurves=Object.keys(preset.advanced.curves??{}) as CurveChannel[]
    const develop=mergeDevelop(target.develop,preset.develop,changedCurves)
    if(develop)next.develop=develop;else if(next.develop)delete next.develop
    return next
  }
  const next={...target,contrast:preset.color.contrast,saturation:preset.color.saturation,vibrance:preset.color.vibrance,advancedColor:normalizeAdvancedColor(preset.color.advancedColor)}
  if(preset.color.develop)next.develop=parseDevelop(preset.color.develop)
  else if(next.develop)delete next.develop
  return next
}
export function uniquePresetName(name:string,presets:readonly ColorPreset[]){
  const base=name.trim().slice(0,60)||'Preset importado'
  const seen=new Set(presets.map(p=>p.name.toLocaleLowerCase('pt-BR')))
  if(!seen.has(base.toLocaleLowerCase('pt-BR')))return base
  for(let i=2;i<=MAX_COLOR_PRESETS+2;i++){
    const suffix=' ('+i+')',candidate=base.slice(0,60-suffix.length)+suffix
    if(!seen.has(candidate.toLocaleLowerCase('pt-BR')))return candidate
  }
  throw new Error('Não foi possível escolher um nome único.')
}
/** Lossless portable Alatus backup, independent of external XMP semantics. */
export function serializeNativePreset(preset:ColorPreset){
  const [safe]=normalizeColorPresets([preset])
  if(!safe)throw Error('Preset inválido.')
  return JSON.stringify({format:'alatus-photo-preset',version:1,preset:safe},null,2)
}
export function parseNativePreset(text:string,id:string):ColorPreset{
  let raw:unknown
  try{raw=JSON.parse(text)}catch{throw Error('Arquivo JSON inválido.')}
  if(!record(raw)||raw.format!=='alatus-photo-preset'||raw.version!==1||!record(raw.preset))throw Error('Não é um preset Alatus Photo compatível.')
  const color=raw.preset.color
  if(raw.preset.source===undefined&&(!record(color)||!['contrast','saturation','vibrance'].every(k=>typeof color[k]==='number'&&Number.isFinite(color[k]))||!hasAdvancedPatch(color.advancedColor)))throw Error('Preset Alatus incompleto.')
  // Re-importing never overwrites an existing preset ID.
  const [safe]=normalizeColorPresets([{...raw.preset,id}])
  if(!safe)throw Error('Preset Alatus sem ajustes válidos.')
  return safe
}
