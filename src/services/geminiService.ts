import type { AIAnalysisResult, PhotoAdjustments, StyleProfile } from '../types/photo.ts'
import { requestGeminiAnalysis } from './geminiRequest.ts'

// Synthetic 96×64 color chart; no user photo is sent during preflight.
const TEST_IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAAiUlEQVR4nO3QMQ3AIABFQbxUCRN7UwX4YEIEOkgV1UlV/IHkXp6CK1e4Ee4LVwABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABOhjovWv0Nnf0vp7ogAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAAdDPQDKOlF/4TPxSkAAAAASUVORK5CYII='

export interface AnalyzeOptions {
  apiKey?: string
  styleProfile?: StyleProfile
  customInstruction?: string
  signal?: AbortSignal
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
  static async checkConnection(apiKey?: string, signal?: AbortSignal): Promise<void> {
    await requestGeminiAnalysis('/api/analyze-photo', {
      apiKey: apiKey?.trim() || undefined,
      base64Image: TEST_IMAGE,
      mimeType: 'image/png',
      styleProfile: 'natural',
      filename: 'alatus-connection-test.png'
    }, signal)
  }

  static async testApiKey(apiKey: string): Promise<{ success: boolean; message: string }> {
    try {
      await this.checkConnection(apiKey)
      return { success: true, message: 'Gemini conectado: análise de imagem validada com sucesso.' }
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : 'Falha ao testar a conexão.' }
    }
  }

  /** Remote-only. The processing coordinator decides whether to offer local mode. */
  static async analyzePhoto(file: File, options: AnalyzeOptions = {}): Promise<AIAnalysisResult> {
    const { apiKey, styleProfile = 'natural', customInstruction = '', signal } = options
    const { base64, mimeType } = await fileToBase64(file)
    return requestGeminiAnalysis('/api/analyze-photo', {
      apiKey: apiKey?.trim() || undefined,
      base64Image: base64,
      mimeType,
      styleProfile,
      customInstruction,
      filename: file.name
    }, signal)
  }

  static async reanalyzePhoto(
    file: File,
    currentAdjustments: PhotoAdjustments,
    userFeedback: string,
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<AIAnalysisResult> {
    const { base64, mimeType } = await fileToBase64(file)
    return requestGeminiAnalysis('/api/reanalyze-photo', {
      apiKey: apiKey?.trim() || undefined,
      base64Image: base64,
      mimeType,
      currentAdjustments,
      userFeedback
    }, signal, currentAdjustments)
  }

  static applyLocalReanalysis(
    currentAdjustments: PhotoAdjustments,
    userFeedback: string
  ): AIAnalysisResult {
    const feedbackLower = userFeedback.toLowerCase()
    const updated = { ...currentAdjustments }

    if (feedbackLower.includes('cinemat') || feedbackLower.includes('filme')) {
      updated.contrast += 8
      updated.shadows += 6
      updated.temperature += 60
      updated.vibrance += 5
    } else if (feedbackLower.includes('natural') || feedbackLower.includes('menos')) {
      updated.contrast = Math.round(updated.contrast * 0.6)
      updated.saturation = Math.round(updated.saturation * 0.7)
      updated.vibrance = Math.round(updated.vibrance * 0.7)
      updated.sharpness = Math.round(updated.sharpness * 0.8)
    } else if (feedbackLower.includes('amarel') || feedbackLower.includes('menos quente') || feedbackLower.includes('esfriar') || feedbackLower.includes('fria') || feedbackLower.includes('azul')) {
      updated.temperature = Math.max(-1000, updated.temperature - 150)
      // If still excessively warm, force into neutral/slightly cool zone
      if (updated.temperature > 0) updated.temperature = -40
    } else if (feedbackLower.includes('quente') || feedbackLower.includes('dourad')) {
      updated.temperature = Math.min(1000, updated.temperature + 100)
    } else if (feedbackLower.includes('clara') || feedbackLower.includes('exposi')) {
      updated.exposure += 0.25
    } else if (feedbackLower.includes('escura') || feedbackLower.includes('sub')) {
      updated.exposure -= 0.25
    } else if (feedbackLower.includes('nitidez') || feedbackLower.includes('nitid')) {
      updated.sharpness = Math.min(100, updated.sharpness + 15)
    } else {
      updated.contrast += 4
      updated.vibrance += 6
    }

    return {
      image_type: 'portrait',
      environment: 'indoor',
      lighting: { quality: 'soft', exposure: 0, temperature: 'neutral' },
      subject: { people: true, skin_visible: true },
      composition: { quality: 'good', crop_recommended: false, straighten_degrees: 0 },
      recommended_edit: updated,
      style: 'custom',
      confidence: 0.95,
      reasoning_summary: `Reanálise aplicada: "${userFeedback}" refinando balanço e contraste.`,
      simulated: true
    }
  }
}
