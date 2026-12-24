/** Workspace-only preferences. Independent of photo edits, analysis and export. */
export interface StudioLayoutPreferences {
  panelWidth:number
  filmHeight:number
  mobilePanelHeight:number
  filmCollapsed:boolean
  histogramOpen:boolean
}
export const STUDIO_LAYOUT_KEY='alatus-studio-layout-v1'
export const DEFAULT_STUDIO_LAYOUT:StudioLayoutPreferences={
  panelWidth:430,
  filmHeight:134,
  mobilePanelHeight:300,
  filmCollapsed:false,
  histogramOpen:false
}
export const RESIZE_HANDLE_SIZE=12
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))
const safeNumber=(value:unknown,fallback:number,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)?Math.round(clamp(value,min,max)):fallback
export function normalizeStudioLayout(raw:unknown):StudioLayoutPreferences{
  const p=raw&&typeof raw==='object'?raw as Partial<StudioLayoutPreferences>:{}
  return {
    panelWidth:safeNumber(p.panelWidth,DEFAULT_STUDIO_LAYOUT.panelWidth,300,780),
    filmHeight:safeNumber(p.filmHeight,DEFAULT_STUDIO_LAYOUT.filmHeight,100,300),
    mobilePanelHeight:safeNumber(p.mobilePanelHeight,DEFAULT_STUDIO_LAYOUT.mobilePanelHeight,160,580),
    filmCollapsed:typeof p.filmCollapsed==='boolean'?p.filmCollapsed:DEFAULT_STUDIO_LAYOUT.filmCollapsed,
    histogramOpen:typeof p.histogramOpen==='boolean'?p.histogramOpen:DEFAULT_STUDIO_LAYOUT.histogramOpen
  }
}
export function loadStudioLayout(storage?:Pick<Storage,'getItem'>):StudioLayoutPreferences{
  try{
    const value=storage?.getItem(STUDIO_LAYOUT_KEY)
    return normalizeStudioLayout(value?JSON.parse(value):null)
  }catch{return {...DEFAULT_STUDIO_LAYOUT}}
}
export function saveStudioLayout(storage:Pick<Storage,'setItem'>|undefined,value:StudioLayoutPreferences){
  try{storage?.setItem(STUDIO_LAYOUT_KEY,JSON.stringify(normalizeStudioLayout(value)))}catch{/* private mode or quota */}
}
export interface ResizeBounds {min:number;max:number}
export function getPanelWidthBounds(workspaceWidth:number):ResizeBounds{
  // Always retain room for the photograph while adjusting horizontally.
  const max=Math.max(1,Math.min(780,Math.floor(workspaceWidth)-340-RESIZE_HANDLE_SIZE))
  return {min:Math.min(300,max),max}
}
export function getFilmHeightBounds(workspaceHeight:number):ResizeBounds{
  // On short screens yield vertical space to the picture and the disclosure controls.
  const max=Math.max(0,Math.min(300,Math.floor(workspaceHeight)-270-RESIZE_HANDLE_SIZE))
  return {min:Math.min(100,max),max}
}
export function getMobilePanelBounds(stageHeight:number):ResizeBounds{
  // The preview stays above the panel; don't let the dock fill the entire view.
  const max=Math.max(0,Math.min(580,Math.floor(stageHeight)-140-RESIZE_HANDLE_SIZE,Math.floor(stageHeight*.67)))
  return {min:Math.min(160,max),max}
}
export function clampLayoutSize(value:number,bounds:ResizeBounds):number{
  return Math.round(clamp(Number.isFinite(value)?value:bounds.min,bounds.min,bounds.max))
}
export function resizeFromPointer(startSize:number,startCoordinate:number,currentCoordinate:number,bounds:ResizeBounds,direction:1|-1):number{
  return clampLayoutSize(startSize+(currentCoordinate-startCoordinate)*direction,bounds)
}
export function resizeFromKey(key:string,value:number,bounds:ResizeBounds,orientation:'vertical'|'horizontal',direction:1|-1,large=false):number|undefined{
  if(key==='Home')return bounds.min
  if(key==='End')return bounds.max
  const delta=orientation==='vertical'?(key==='ArrowLeft'?-1:key==='ArrowRight'?1:0):(key==='ArrowUp'?-1:key==='ArrowDown'?1:0)
  if(!delta)return undefined
  return clampLayoutSize(value+delta*direction*(large?64:16),bounds)
}
