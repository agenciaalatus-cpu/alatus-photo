import {parseDevelop,type DevelopEffects} from './developEffects.ts'
import type { PhotoItem, PhotoAdjustments, AIAnalysisResult, ReviewMark } from '../types/photo.ts'
import { normalizeAdvancedColor } from '../../shared/advancedColor.js'
import { MAX_MASKS, normalizeMasks } from './localMasks.ts'
import { DEFAULT_ADJUSTMENTS } from '../types/photo.ts'

export const ADJUSTMENT_GROUPS = {
  light: { label: 'Luz e contraste', keys: ['exposure','contrast','highlights','shadows','whites','blacks'] },
  color: { label: 'Cor e balanço de branco', keys: ['temperature','tint','saturation','vibrance'] },
  advanced: { label: 'Cor avançada e acabamento', keys: [] },
  detail: { label: 'Nitidez e ruído', keys: ['sharpness','noise_reduction'] },
  geometry: { label: 'Rotação', keys: ['rotation'] },
  selective: { label: 'Máscaras tonais e de cor (sem posições)', keys: [] }
} as const
export type AdjustmentGroup = keyof typeof ADJUSTMENT_GROUPS
export type StatusFilter = 'all' | 'ready' | 'waiting' | 'error' | 'active'
export type ReviewFilter = 'all' | ReviewMark
export type SortOrder = 'import' | 'name' | 'size'
export interface BatchFilter {
  search: string
  status: StatusFilter
  review: ReviewFilter
  onlySelected: boolean
  sort: SortOrder
}
export const DEFAULT_FILTER: BatchFilter = { search: '', status: 'all', review: 'all', onlySelected: false, sort: 'import' }

export function isPending(photo: PhotoItem) {
  return photo.status === 'waiting' || photo.status === 'error'
}
export function isReady(photo: PhotoItem) {
  return Boolean(photo.originalUrl) && (photo.status === 'completed' ||
    (Boolean(photo.manualEdited || photo.lastUpdated) && photo.status !== 'analyzing' && photo.status !== 'editing'))
}
export function getReview(photo: PhotoItem): ReviewMark {
  return photo.reviewMark === 'approved' || photo.reviewMark === 'review' ? photo.reviewMark : 'none'
}
export function filterBatch(photos: readonly PhotoItem[], selection: ReadonlySet<string>, filter: BatchFilter) {
  const q = filter.search.trim().toLocaleLowerCase('pt-BR')
  const items = photos.filter(p =>
    (!q || p.filename.toLocaleLowerCase('pt-BR').includes(q)) &&
    (!filter.onlySelected || selection.has(p.id)) &&
    (filter.review === 'all' || getReview(p) === filter.review) &&
    (filter.status === 'all' || (filter.status === 'ready' && isReady(p)) ||
      (filter.status === 'waiting' && p.status === 'waiting') ||
      (filter.status === 'error' && p.status === 'error') ||
      (filter.status === 'active' && (p.status === 'analyzing' || p.status === 'editing'))))
  if (filter.sort === 'name') items.sort((a,b)=>a.filename.localeCompare(b.filename,'pt-BR',{numeric:true}))
  else if (filter.sort === 'size') items.sort((a,b)=>b.fileSize-a.fileSize)
  return items
}
export function toggleSelection(previous: ReadonlySet<string>, ids: readonly string[], checked: boolean) {
  const next = new Set(previous)
  for (const id of ids) checked ? next.add(id) : next.delete(id)
  return next
}
/** An explicit empty selection never expands to all photos. */
export function resolveScope(photos: readonly PhotoItem[], ids?: readonly string[]) {
  if (ids === undefined) return [...photos]
  const wanted = new Set(ids)
  return photos.filter(p => wanted.has(p.id))
}
export function mergeAdjustmentGroups(source: PhotoAdjustments, target: PhotoAdjustments, groups: readonly AdjustmentGroup[]) {
  const next = { ...target }
  const from=parseDevelop(source.develop),finish=parseDevelop(target.develop)
  const detailKeys=['sharpenRadius','sharpenDetail','sharpenMasking','luminanceDetail','luminanceContrast','colorNoise','colorNoiseDetail','colorNoiseSmoothness'] as const
  const copyDetail=()=>{
    for(const k of detailKeys){delete finish[k];if(from[k]!==undefined)finish[k]=from[k]}
  }
  for (const group of groups) {
    if(group==='advanced'){
      next.advancedColor=source.advancedColor?normalizeAdvancedColor(source.advancedColor):undefined
      // Style effects copy independently of saturation scale and basic detail settings.
      const preserve=['fullSaturation',...detailKeys] as const
      for(const key of Object.keys(finish) as (keyof DevelopEffects)[])if(!preserve.includes(key as typeof preserve[number]))delete finish[key]
      const style={...from};for(const key of preserve)delete style[key]
      Object.assign(finish,style);continue
    }
    if(group==='color'){delete finish.fullSaturation;if(from.fullSaturation!==undefined)finish.fullSaturation=from.fullSaturation}
    if(group==='detail')copyDetail()
    if(group==='selective'){
      const local=normalizeMasks(target.masks).filter(m=>m.kind==='region')
      const portable=normalizeMasks(source.masks).filter(m=>m.kind!=='region')
      next.masks=normalizeMasks([...local,...portable].slice(0,MAX_MASKS))
      continue
    }
    for (const key of ADJUSTMENT_GROUPS[group].keys) next[key] = source[key] ?? DEFAULT_ADJUSTMENTS[key] ?? 0
  }
  if(Object.keys(finish).length)next.develop=parseDevelop(finish);else if(next.develop)delete next.develop
  return next
}
export function sameAdjustments(a: PhotoAdjustments,b: PhotoAdjustments) {
  return (Object.keys(DEFAULT_ADJUSTMENTS) as Array<keyof PhotoAdjustments>).every(k => (a[k] ?? DEFAULT_ADJUSTMENTS[k]) === (b[k] ?? DEFAULT_ADJUSTMENTS[k])) &&
    JSON.stringify(normalizeAdvancedColor(a.advancedColor)) === JSON.stringify(normalizeAdvancedColor(b.advancedColor)) &&
    JSON.stringify(parseDevelop(a.develop)) === JSON.stringify(parseDevelop(b.develop)) &&
    JSON.stringify(a.crop ?? null) === JSON.stringify(b.crop ?? null) &&
    JSON.stringify(normalizeMasks(a.masks)) === JSON.stringify(normalizeMasks(b.masks))
}
export interface EditSnapshot {
  userAdjustments: PhotoAdjustments
  analysis?: AIAnalysisResult
  isOnlyAnalyzed?: boolean
  manualEdited?: boolean
  lastUpdated?: number
}
export interface EditChange { id: string; before: EditSnapshot; after: EditSnapshot }
export interface EditTransaction { changes: EditChange[]; label: string; mergeKey?: string; at: number }
export interface EditTimeline { undo: EditTransaction[]; redo: EditTransaction[] }
export const emptyTimeline = (): EditTimeline => ({undo:[],redo:[]})

export function snapshotPhoto(p: PhotoItem): EditSnapshot {
  return {userAdjustments:p.userAdjustments,analysis:p.analysis,isOnlyAnalyzed:p.isOnlyAnalyzed,manualEdited:p.manualEdited,lastUpdated:p.lastUpdated}
}
export function manualChange(p: PhotoItem, adjustments: PhotoAdjustments, analysis?: AIAnalysisResult, timestamp = Date.now()): EditChange | null {
  if (sameAdjustments(p.userAdjustments,adjustments) && (!analysis || analysis === p.analysis)) return null
  return {id:p.id,before:snapshotPhoto(p),after:{
    userAdjustments:{...adjustments},analysis:analysis ?? p.analysis,isOnlyAnalyzed:false,manualEdited:true,lastUpdated:timestamp
  }}
}
/** Slider events within a brief drag become one undo entry. Sync is a multi-photo transaction. */
export function pushEdit(timeline: EditTimeline, transaction: EditTransaction): EditTimeline {
  if (!transaction.changes.length) return timeline
  const undo = [...timeline.undo], last = undo.at(-1)
  if (last?.mergeKey && last.mergeKey === transaction.mergeKey &&
      last.changes.length === 1 && transaction.changes.length === 1 &&
      last.changes[0].id === transaction.changes[0].id &&
      transaction.at-last.at <= 550) {
    undo[undo.length-1] = {...transaction,changes:[{...transaction.changes[0], before:last.changes[0].before}]}
  } else undo.push(transaction)
  return {undo:undo.slice(-45),redo:[]}
}
export function stepTimeline(timeline: EditTimeline, direction: 'undo'|'redo') {
  const stack = timeline[direction]
  const tx = stack.at(-1)
  if (!tx) return {timeline, transaction:undefined}
  return {timeline:direction === 'undo' ? {undo:stack.slice(0,-1),redo:[...timeline.redo,tx]} : {undo:[...timeline.undo,tx],redo:stack.slice(0,-1)}, transaction:tx}
}
export function applyEditTransaction(photos: readonly PhotoItem[], tx: EditTransaction, direction: 'undo'|'redo'): PhotoItem[] {
  const byId = new Map(tx.changes.map(c=>[c.id,c]))
  return photos.map(p => {
    const change = byId.get(p.id)
    if (!change) return p
    return {...p,...(direction==='undo' ? change.before : change.after)}
  })
}
export function buildHistogram(rgba: ArrayLike<number>, bins=64) {
  const count = Math.max(2,Math.min(256,Math.floor(bins)))
  const red = new Array<number>(count).fill(0),green = red.slice(),blue = red.slice(),luma = red.slice()
  const index = (v:number) => Math.min(count-1,Math.max(0,Math.floor(v*count/256)))
  let pixels=0,shadows=0,highlights=0,channelHigh=0
  for (let i=0;i+3<rgba.length;i+=4) {
    if(rgba[i+3]<128) continue
    const r=rgba[i],g=rgba[i+1],b=rgba[i+2],y=.2126*r+.7152*g+.0722*b
    red[index(r)]++;green[index(g)]++;blue[index(b)]++;luma[index(y)]++;pixels++
    shadows+=Number(y<=3);highlights+=Number(y>=252);channelHigh+=Number(Math.max(r,g,b)>=252)
  }
  return {red,green,blue,luma,pixels,shadows:pixels?shadows/pixels:0,highlights:pixels?highlights/pixels:0,channelHigh:pixels?channelHigh/pixels:0}
}
