import type { AIAnalysisResult, PhotoAdjustments, PhotoDiagnostics, StyleProfile } from '../types/photo.ts'
import { requestGeminiAnalysis } from './geminiRequest.ts'
import { SAFE_BOUNDS } from '../types/photo.ts'
import { sliderKeys } from './editorialCalibration.ts'

// Synthetic 96×64 color chart; no user photo is sent during preflight.
const TEST_IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAAiUlEQVR4nO3QMQ3AIABFQbxUCRN7UwX4YEIEOkgV1UlV/IHkXp6CK1e4Ee4LVwABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABOhjovWv0Nnf0vp7ogAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAAdDPQDKOlF/4TPxSkAAAAASUVORK5CYII='

export interface AnalyzeOptions {
  apiKey?: string
  styleProfile?: StyleProfile
  customInstruction?: string
  signal?: AbortSignal
  diagnostics?: PhotoDiagnostics
}

/**
 * Converts and optimizes an image file into a lightweight base64 string for Gemini analysis,
 * ensuring fast transmission and staying well within Vercel Serverless Function 4.5MB limits.
 */
export async function fileToBase64(file: File | Blob, maxDimension = 1400): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      URL.revokeObjectURL(url)
      try {
        let w = img.naturalWidth || 800
        let h = img.naturalHeight || 600

        // Downsample if larger than maxDimension
        if (w > maxDimension || h > maxDimension) {
          const ratio = Math.min(maxDimension / w, maxDimension / h)
          w = Math.max(1, Math.round(w * ratio))
          h = Math.max(1, Math.round(h * ratio))
        }

        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          // Fallback to direct file reader
          directFileReader(file).then(resolve).catch(reject)
          return
        }

        ctx.drawImage(img, 0, 0, w, h)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
        const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
        if (match) {
          resolve({ mimeType: match[1], base64: match[2] })
        } else {
          directFileReader(file).then(resolve).catch(reject)
        }
      } catch (error) {
        reject(error)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      directFileReader(file).then(resolve).catch(reject)
    }
    img.src = url
  })
}

function directFileReader(file: File | Blob): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result as string
      const match = result.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
      if (match) {
        resolve({ mimeType: match[1], base64: match[2] })
      } else {
        const base64 = result.split(',')[1] || result
        resolve({ mimeType: file.type || 'image/jpeg', base64 })
      }
    }
    reader.onerror = (err) => reject(err)
    reader.readAsDataURL(file)
  })
}

/**
 * Service for communicating with Google Gemini API
 */
export class GeminiService {
  /** Check real image analysis without uploading any of the user's photographs. */
  static async checkConnection(apiKey?: string, signal?: AbortSignal): Promise<{model?:string;latencyMs:number}> {
    const started=Date.now()
    const result=await requestGeminiAnalysis('/api/analyze-photo', {
      apiKey: apiKey?.trim() || undefined,
      base64Image: TEST_IMAGE,
      mimeType: 'image/png',
      styleProfile: 'natural',
      filename: 'alatus-connection-test.png'
    }, signal)
    return {model:result.geminiModel,latencyMs:Date.now()-started}
  }

  static async testApiKey(apiKey: string): Promise<{ success: boolean; message: string }> {
    try {
      const {model,latencyMs}=await this.checkConnection(apiKey)
      return { success: true, message: `Gemini conectado: análise de imagem validada com sucesso${model?' · '+model:''} · ${(latencyMs/1000).toFixed(1)} s.` }
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : 'Falha ao testar a conexão.' }
    }
  }

  /** Remote-only. The processing coordinator decides whether to offer local mode. */
  static async analyzePhoto(file: File, options: AnalyzeOptions = {}): Promise<AIAnalysisResult> {
    const { apiKey, styleProfile = 'natural', customInstruction = '', signal, diagnostics } = options
    const { base64, mimeType } = await fileToBase64(file)
    return requestGeminiAnalysis('/api/analyze-photo', {
      apiKey: apiKey?.trim() || undefined,
      base64Image: base64,
      mimeType,
      styleProfile,
      customInstruction,
      diagnostics,
      filename: file.name
    }, signal)
  }

  static async reanalyzePhoto(
    file: File,
    currentAdjustments: PhotoAdjustments,
    userFeedback: string,
    apiKey?: string,
    signal?: AbortSignal,
    styleProfile: StyleProfile = 'natural',
    diagnostics?: PhotoDiagnostics
  ): Promise<AIAnalysisResult> {
    const { base64, mimeType } = await fileToBase64(file)
    const {masks: _localMasks,...globalAdjustments}=currentAdjustments
    const result = await requestGeminiAnalysis('/api/reanalyze-photo', {
      apiKey: apiKey?.trim() || undefined,
      base64Image: base64,
      mimeType,
      currentAdjustments:globalAdjustments,
      userFeedback,
      styleProfile,
      diagnostics
    }, signal, currentAdjustments)
    return { ...result, style: styleProfile, diagnostics, harmonized: false }
  }

  /** Explicitly limited keyword-based local revision; never claim semantic understanding. */
  static applyLocalReanalysis(
    currentAdjustments: PhotoAdjustments,
    userFeedback: string,
    previous?: AIAnalysisResult
  ): AIAnalysisResult {
    const text = userFeedback.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const updated = { ...currentAdjustments }
    let change = ''
    if (/amarel|menos quente|esfri|fria|frio|neutraliz/.test(text)) {
      updated.temperature -= 100
      change = 'redução moderada da temperatura'
    } else if (/quente|aquec|dourad/.test(text)) {
      updated.temperature += 100
      change = 'aumento moderado da temperatura'
    } else if (/cinemat|filme/.test(text)) {
      updated.contrast += 6; updated.highlights -= 8; updated.saturation -= 3
      change = 'contraste e realces mais cinematográficos'
    } else if (/natural|suav|menos satur/.test(text)) {
      updated.contrast *= .8; updated.saturation *= .7; updated.vibrance *= .7; updated.sharpness *= .8
      change = 'suavização de contraste, saturação e nitidez'
    } else if (/escura|escurec|menos exposi/.test(text)) {
      updated.exposure -= .2
      change = 'redução da exposição'
    } else if (/clara|clare|exposi/.test(text)) {
      updated.exposure += .2
      change = 'aumento da exposição'
    } else if (/nitidez|nitid/.test(text)) {
      updated.sharpness += 8
      change = 'aumento moderado de nitidez'
    } else if (/contraste|sombras/.test(text)) {
      updated.contrast += 5
      updated.shadows -= 4
      change = 'contraste e sombras mais profundas'
    } else {
      throw new Error('O motor local não interpreta esse pedido livre. Use os controles manuais ou tente novamente com Gemini.')
    }
    for (const key of sliderKeys) {
      if (updated[key] === currentAdjustments[key]) continue
      const bounds = SAFE_BOUNDS[key]
      updated[key] = Math.max(bounds.min, Math.min(bounds.max, updated[key]))
    }
    return {
      image_type: previous?.image_type || 'other',
      environment: previous?.environment || 'mixed',
      lighting: previous?.lighting || { quality: 'balanced', exposure: 0, temperature: 'neutral' },
      subject: previous?.subject || { people: false, skin_visible: false },
      composition: previous?.composition || { quality: 'good', crop_recommended: false, straighten_degrees: 0 },
      recommended_edit: updated,
      style: previous?.style || 'custom',
      confidence: .5,
      reasoning_summary: `Revisão por regra do motor local: ${change}. Não houve nova análise visual da IA.`,
      simulated: true,
      diagnostics: previous?.diagnostics,
      harmonized: false
    }
  }
}
