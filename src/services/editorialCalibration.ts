import { getPhotoProfile, normalizeProfile } from '../../shared/photoProfiles.js'
import type { AIAnalysisResult, PhotoAdjustments, PhotoDiagnostics, StyleProfile } from '../types/photo.ts'
import { DEFAULT_ADJUSTMENTS, SAFE_BOUNDS } from '../types/photo.ts'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const sliderKeys = [
  'exposure','contrast','highlights','shadows','whites','blacks','temperature',
  'tint','saturation','vibrance','sharpness','noise_reduction'
] as const

/** Quantiles inform conservative corrections; no inference of actual camera ISO or faces. */
export function recommendLocal(d: PhotoDiagnostics, style: StyleProfile): PhotoAdjustments {
  const p = getPhotoProfile(style)
  const darkLook = p.tone === 'dark' || (d.p50 < 58 && d.p95 > 180 && d.shadowRatio > .45)
  const highKey = d.p50 > 190 && d.highlightRatio > .35
  const target = darkLook ? 72 : p.tone === 'bright' ? 145 : 125
  const rawEV = d.p50 > 12 ? Math.log2(target/d.p50) * 1.55 : .45
  let exposure = highKey ? 0 : Math.abs(rawEV) < .14 ? 0 : clamp(rawEV, -.65, darkLook ? .35 : 1)
  if (d.p95 > 238) exposure = Math.min(exposure, d.highlightRatio > .20 ? .10 : .30)
  const neutralEvidence = d.neutralRatio > .22 && !darkLook && d.chroma < .32
  const skinCaution = style === 'portrait' || style === 'event' || style === 'stage' || d.skinLikeRatio > .16
  const alreadyContrast = d.p95-d.p05 > 195
  const neutralOnly = style === 'neutral'
  return {
    ...DEFAULT_ADJUSTMENTS,
    exposure: Math.round(exposure*100)/100,
    contrast: alreadyContrast ? Math.min(p.contrast, 1) : p.contrast,
    highlights: d.p95 > 230 && !highKey ? -Math.round(clamp((d.p95-228)*1.1 + d.clippedRatio*25,0,38)) : 0,
    shadows: Math.round(clamp((darkLook || neutralOnly ? 0 : d.shadowRatio*28) + p.shadows, -8, darkLook ? 12 : 29)),
    whites: 0,
    blacks: d.p05 < 7 ? 0 : style === 'cinematic' ? -5 : 0,
    temperature: neutralEvidence && Math.abs(d.warmCast) > 4 ? Math.round(clamp(-d.warmCast*6,-180,180)) : 0,
    tint: neutralEvidence && Math.abs(d.greenCast) > 4 ? Math.round(clamp(-d.greenCast*.7,-12,12)) : 0,
    saturation: d.chroma > .38 ? Math.min(p.saturation,-3) : p.saturation,
    vibrance: d.chroma > .38 ? Math.min(p.vibrance,2) : p.vibrance,
    sharpness: darkLook ? Math.min(p.sharpness,10) : skinCaution ? Math.min(p.sharpness,12) : p.sharpness,
    noise_reduction: neutralOnly ? 0 : darkLook ? 14 : d.p50 < 85 ? 9 : 3
  }
}

/** Protect automatic results, while respecting intentional high/low-key light and the chosen amount. */
export function calibrateAnalysis(
  analysis: AIAnalysisResult, d: PhotoDiagnostics, style: StyleProfile, intensity = 85
): AIAnalysisResult {
  const p = getPhotoProfile(style)
  const raw = { ...analysis.recommended_edit }
  const darkLook = p.tone === 'dark' || analysis.environment === 'night' ||
    (d.p50 < 58 && d.p95 > 180 && d.shadowRatio > .45)
  const highKey = d.p50 > 190 && d.highlightRatio > .35
  const people = analysis.subject.people || analysis.subject.skin_visible || ['portrait','event','stage'].includes(style) ||
    (Boolean(analysis.simulated) && d.skinLikeRatio > .16)
  // Automatic edits use a narrower envelope than the unrestricted manual sliders.
  raw.contrast = clamp(raw.contrast,-25,26)
  raw.highlights = clamp(raw.highlights,-65,32)
  raw.shadows = clamp(raw.shadows,-35,50)
  raw.whites = clamp(raw.whites,-35,35)
  raw.blacks = clamp(raw.blacks,-35,35)
  raw.saturation = clamp(raw.saturation,-24,22)
  raw.vibrance = clamp(raw.vibrance,-24,32)
  raw.sharpness = clamp(raw.sharpness,0,42)
  raw.noise_reduction = clamp(raw.noise_reduction,0,45)
  raw.exposure = clamp(raw.exposure, highKey ? -.25 : -1.15, darkLook ? .65 : 1.35)
  if (d.p95 > 240 && d.clippedRatio > .05) {
    raw.exposure = Math.min(raw.exposure, highKey ? .08 : .3)
    raw.highlights = Math.min(raw.highlights, 0)
    raw.whites = Math.min(raw.whites, 0)
  }
  if (darkLook) raw.shadows = Math.min(raw.shadows, 32)
  raw.temperature = clamp(raw.temperature, darkLook ? -160 : -450, darkLook ? 160 : 450)
  raw.tint = clamp(raw.tint, darkLook ? -10 : -25, darkLook ? 10 : 25)
  if (people) {
    raw.saturation = Math.min(raw.saturation, 8)
    raw.vibrance = Math.min(raw.vibrance, 16)
    raw.sharpness = Math.min(raw.sharpness, 22)
    raw.tint = clamp(raw.tint,-15,15)
  }
  if (d.chroma > .38) {
    raw.saturation = Math.min(raw.saturation, 4)
    raw.vibrance = Math.min(raw.vibrance, 12)
  }
  if (darkLook || d.p50 < 65) {
    raw.sharpness = Math.min(raw.sharpness, 20)
    raw.noise_reduction = Math.min(raw.noise_reduction, 45)
  }
  if (style === 'neutral' || style === 'product') {
    raw.saturation = clamp(raw.saturation,-12,5)
    raw.vibrance = clamp(raw.vibrance,-10,6)
  }
  const amount = clamp(Number.isFinite(intensity) ? intensity : 85, 0, 100)/100
  const adjusted = { ...DEFAULT_ADJUSTMENTS }
  for (const key of sliderKeys) {
    const limit = SAFE_BOUNDS[key]
    const value = clamp(Number.isFinite(raw[key]) ? raw[key] : 0,limit.min,limit.max)*amount
    adjusted[key] = key === 'exposure' ? Math.round(value*100)/100 : Math.round(value)
  }
  return { ...analysis, style: normalizeProfile(style), recommended_edit: adjusted, diagnostics: d }
}
