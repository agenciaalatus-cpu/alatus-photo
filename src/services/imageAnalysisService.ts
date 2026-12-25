import type { AIAnalysisResult, PhotoAdjustments, PhotoDiagnostics, StyleProfile } from '../types/photo.ts'
import { SAFE_BOUNDS, DEFAULT_ADJUSTMENTS } from '../types/photo.ts'
import { recommendLocal } from './editorialCalibration.ts'
import { parseGeminiMasks } from './localMasks.ts'
import { hasAdvancedPatch, normalizeAdvancedColor } from '../../shared/advancedColor.js'
import { measureImage } from './photoDiagnostics.ts'

/**
 * Clamps a numerical value within [min, max]
 */
function clamp(val: number, min: number, max: number): number {
  if (isNaN(val) || val === null || val === undefined) return 0
  return Math.max(min, Math.min(max, val))
}

/**
 * Validates and normalizes Gemini AI recommended edit parameters
 * strictly adhering to safe ranges specified in Section 7 of the specification.
 */
export function validateAndNormalizeAdjustments(raw: any, peoplePresent: boolean = false): PhotoAdjustments {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ADJUSTMENTS }
  }

  const normalized: PhotoAdjustments = {
    exposure: clamp(Number(raw.exposure ?? 0), SAFE_BOUNDS.exposure.min, SAFE_BOUNDS.exposure.max),
    contrast: clamp(Number(raw.contrast ?? 0), SAFE_BOUNDS.contrast.min, SAFE_BOUNDS.contrast.max),
    highlights: clamp(Number(raw.highlights ?? 0), SAFE_BOUNDS.highlights.min, SAFE_BOUNDS.highlights.max),
    shadows: clamp(Number(raw.shadows ?? 0), SAFE_BOUNDS.shadows.min, SAFE_BOUNDS.shadows.max),
    whites: clamp(Number(raw.whites ?? 0), SAFE_BOUNDS.whites.min, SAFE_BOUNDS.whites.max),
    blacks: clamp(Number(raw.blacks ?? 0), SAFE_BOUNDS.blacks.min, SAFE_BOUNDS.blacks.max),
    temperature: clamp(Number(raw.temperature ?? 0), SAFE_BOUNDS.temperature.min, SAFE_BOUNDS.temperature.max),
    tint: clamp(Number(raw.tint ?? 0), SAFE_BOUNDS.tint.min, SAFE_BOUNDS.tint.max),
    saturation: clamp(Number(raw.saturation ?? 0), SAFE_BOUNDS.saturation.min, SAFE_BOUNDS.saturation.max),
    vibrance: clamp(Number(raw.vibrance ?? 0), SAFE_BOUNDS.vibrance.min, SAFE_BOUNDS.vibrance.max),
    sharpness: clamp(Number(raw.sharpness ?? 0), SAFE_BOUNDS.sharpness.min, SAFE_BOUNDS.sharpness.max),
    noise_reduction: clamp(Number(raw.noise_reduction ?? 0), SAFE_BOUNDS.noise_reduction.min, SAFE_BOUNDS.noise_reduction.max),
    rotation: clamp(Number(raw.rotation ?? raw.straighten_degrees ?? 0), SAFE_BOUNDS.rotation.min, SAFE_BOUNDS.rotation.max)
  }

  if(hasAdvancedPatch(raw.advancedColor))normalized.advancedColor=normalizeAdvancedColor(raw.advancedColor)

  // Section 17: Skin preservation rules
  if (peoplePresent) {
    // Avoid artificial orange / hyper-saturated skin
    normalized.saturation = Math.min(normalized.saturation, 12)
    normalized.vibrance = Math.min(normalized.vibrance, 20)
    // Avoid excessive sharpness on human skin
    normalized.sharpness = Math.min(normalized.sharpness, 25)
    // Protect tint from pulling too magenta or green
    normalized.tint = clamp(normalized.tint, -15, 15)
  }

  return normalized
}

/**
 * Validates the full structured JSON response from Gemini
 */
export function validateAIAnalysis(data: any): AIAnalysisResult {
  if (!data || typeof data !== 'object') {
    throw new Error('Formato de resposta inválido recebido da IA.')
  }

  const peoplePresent = Boolean(data.subject?.people || data.subject?.skin_visible)
  const safeEdits = validateAndNormalizeAdjustments(data.recommended_edit, peoplePresent)

  return {
    image_type: String(data.image_type || 'other'),
    environment: String(data.environment || 'indoor'),
    lighting: {
      quality: data.lighting?.quality || 'balanced',
      exposure: clamp(Number(data.lighting?.exposure ?? 0), -2, 2),
      temperature: data.lighting?.temperature || 'neutral'
    },
    subject: {
      people: peoplePresent,
      skin_visible: Boolean(data.subject?.skin_visible)
    },
    composition: {
      quality: data.composition?.quality || 'good',
      crop_recommended: Boolean(data.composition?.crop_recommended),
      straighten_degrees: clamp(Number(data.composition?.straighten_degrees ?? 0), -45, 45)
    },
    recommended_edit: safeEdits,
    suggestedMasks: parseGeminiMasks(data.selective),
    style: String(data.style || 'natural'),
    confidence: clamp(Number(data.confidence ?? 0.85), 0.1, 1.0),
    reasoning_summary: String(data.reasoning_summary || 'Análise visual concluída com ajustes otimizados para iluminação e cores.')
  }
}

/** Visual diagnostics from measured pixels, not a semantic AI classifier. */
export function analyzeDiagnosticsLocally(d: PhotoDiagnostics, styleProfile: StyleProfile): AIAnalysisResult {
  const dim = d.p50 < 70
  const bright = d.p50 > 190 && d.highlightRatio > .35
  const warm = d.neutralRatio > .22 && d.warmCast > 7
  const cool = d.neutralRatio > .22 && d.warmCast < -7
  const reasoning = bright ? 'Cena de alta luminosidade: preservação dos brancos sem escurecer o fundo.'
    : dim ? 'Predomínio de sombras: compensação moderada, preservando a atmosfera escura.'
    : d.clippedRatio > .05 ? 'Realces próximos do limite: proteção de gradações e contraste.'
    : 'Distribuição tonal equilibrada: ajustes discretos conforme o perfil escolhido.'
  return {
    image_type: 'other',
    environment: 'mixed',
    lighting: {
      quality: dim ? 'dim' : d.p95-d.p05 > 195 ? 'harsh' : 'balanced',
      exposure: 0,
      temperature: warm ? 'warm' : cool ? 'cool' : 'neutral'
    },
    // Pixel colors alone do not establish that a person is present.
    subject: { people: false, skin_visible: false },
    composition: { quality: 'good', crop_recommended: false, straighten_degrees: 0 },
    recommended_edit: recommendLocal(d, styleProfile),
    style: styleProfile,
    confidence: .5,
    reasoning_summary: reasoning + ' Motor local: estimativa por distribuição de pixels, sem identificação do assunto.',
    simulated: true,
    diagnostics: d,
  }
}

export async function analyzeImageLocally(
  img: HTMLImageElement, styleProfile: StyleProfile = 'natural', diagnostics?: PhotoDiagnostics
): Promise<AIAnalysisResult> {
  return analyzeDiagnosticsLocally(diagnostics ?? measureImage(img), styleProfile)
}
