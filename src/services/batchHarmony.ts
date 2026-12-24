import type { AIAnalysisResult, PhotoDiagnostics, PhotoItem } from '../types/photo.ts'

const median = (values: number[]) => {
  const sorted = [...values].sort((a,b) => a-b)
  const middle = Math.floor(sorted.length/2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2
}
const near = (a: PhotoDiagnostics, b: PhotoDiagnostics) =>
  Math.abs(a.p50-b.p50) <= 28 && Math.abs(a.p95-b.p95) <= 35 &&
  Math.abs(a.shadowRatio-b.shadowRatio) <= .20 &&
  Math.abs(a.highlightRatio-b.highlightRatio) <= .20 &&
  Math.abs(a.chroma-b.chroma) <= .085 && Math.abs(a.skinLikeRatio-b.skinLikeRatio) <= .12 &&
  Math.abs(a.warmCast-b.warmCast) <= 9 && Math.abs(a.greenCast-b.greenCast) <= 9

const sameScene = (a: AIAnalysisResult, b: AIAnalysisResult) => Boolean(
  a.diagnostics && b.diagnostics && a.style === b.style &&
  Boolean(a.simulated) === Boolean(b.simulated) && a.image_type === b.image_type &&
  a.environment === b.environment && a.lighting.quality === b.lighting.quality &&
  a.lighting.temperature === b.lighting.temperature && a.subject.people === b.subject.people &&
  a.subject.skin_visible === b.subject.skin_visible && near(a.diagnostics,b.diagnostics)
)

const stylistic = ['contrast','saturation','vibrance'] as const

/** Symmetric, order-independent soft harmonization; never copies another photo's exposure/geometry. */
export function planBatchHarmony(photos: ReadonlyArray<Pick<PhotoItem,'id'|'analysis'|'status'>>): Map<string, AIAnalysisResult> {
  const result = new Map<string, AIAnalysisResult>()
  const eligible = photos.filter(p => p.status === 'completed' && p.analysis?.diagnostics)
  for (const photo of eligible) {
    const a = photo.analysis!
    const peers = eligible.filter(p => p.id !== photo.id && sameScene(a,p.analysis!))
    if (!peers.length) continue
    const group = [a,...peers.map(p => p.analysis!)]
    const edits = {...a.recommended_edit}
    for (const key of stylistic) {
      const center = median(group.map(p => p.recommended_edit[key]))
      const delta = Math.round(Math.max(-4, Math.min(4,(center-edits[key])*.35)))
      edits[key] += delta
    }
    // White balance is harmonized only if near-neutral evidence is strong on every photo,
    // and never on stage/night/mixed lighting. No global temperature matching.
    const safeWB = !['stage','night'].includes(a.style) && !['night','mixed','golden_hour'].includes(a.environment) &&
      group.every(p => p.diagnostics!.neutralRatio > .35 && p.diagnostics!.chroma < .25)
    if (safeWB) {
      for (const [key, cap] of [['temperature',30],['tint',2]] as const) {
        const center = median(group.map(p => p.recommended_edit[key]))
        edits[key] += Math.round(Math.max(-cap, Math.min(cap,(center-edits[key])*.25)))
      }
    }
    if (([...stylistic,'temperature','tint'] as const).some(k => edits[k] !== a.recommended_edit[k])) {
      result.set(photo.id, {...a, recommended_edit: edits, harmonized: true})
    }
  }
  return result
}
