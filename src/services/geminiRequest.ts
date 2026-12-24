import type { AIAnalysisResult, PhotoAdjustments } from '../types/photo.ts'
import { validateAIAnalysis } from './imageAnalysisService.ts'

export class GeminiRequestError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'GeminiRequestError'
    this.code = code
  }
}

const editKeys = [
  'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks',
  'temperature', 'tint', 'saturation', 'vibrance', 'sharpness', 'noise_reduction'
] as const

function responseError(status: number, code: unknown): GeminiRequestError {
  if (code === 'NO_API_KEY') return new GeminiRequestError('NO_API_KEY', 'Chave Gemini não configurada. Verifique as Configurações ou a variável GEMINI_API_KEY no servidor.')
  if (code === 'INVALID_API_KEY' || status === 401 || status === 403) return new GeminiRequestError('INVALID_API_KEY', 'Chave inválida ou sem permissão para acessar o Gemini. Verifique as Configurações.')
  if (code === 'RATE_LIMIT_EXCEEDED') return new GeminiRequestError('RATE_LIMIT_EXCEEDED', 'Limite de requisições do aplicativo atingido. Aguarde um minuto e tente novamente.')
  if (code === 'QUOTA_EXCEEDED' || status === 429) return new GeminiRequestError('QUOTA_EXCEEDED', 'Cota ou limite de requisições do Gemini atingido. Verifique sua cota no Google AI Studio.')
  if (status === 404) return new GeminiRequestError('ENDPOINT_UNAVAILABLE', 'Rota de análise ou modelo Gemini indisponível.')
  if (status === 408 || status === 504) return new GeminiRequestError('TIMEOUT', 'O serviço Gemini demorou demais para responder.')
  if (status === 400 || status === 413) return new GeminiRequestError('BAD_REQUEST', 'O serviço não aceitou os parâmetros da análise ou a imagem.')
  return new GeminiRequestError('SERVICE_ERROR', 'Não foi possível concluir a análise no Gemini. Tente novamente ou verifique o serviço.')
}

/** No fallback here. Reject incomplete/invalid output rather than report a false success. */
export async function requestGeminiAnalysis(
  endpoint: '/api/analyze-photo' | '/api/reanalyze-photo',
  body: Record<string, unknown>,
  signal?: AbortSignal,
  currentAdjustments?: PhotoAdjustments
): Promise<AIAnalysisResult> {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, 60_000)

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    const data = await res.json().catch(() => null)
    signal?.throwIfAborted()
    if (controller.signal.aborted) throw new GeminiRequestError('TIMEOUT', 'O serviço Gemini demorou demais para responder.')
    if (!res.ok) throw responseError(res.status, data?.errorCode || data?.error)
    if (data?.success !== true || !data.analysis || typeof data.analysis !== 'object') {
      throw new GeminiRequestError('INVALID_RESPONSE', 'O Gemini não retornou uma análise de imagem válida.')
    }
    const edits = data.analysis.recommended_edit
    // Reanalysis may intentionally return only modified sliders. Preserve the rest.
    const valid = edits && typeof edits === 'object' && (
      currentAdjustments
        ? editKeys.some(key => Number.isFinite(edits[key])) &&
          editKeys.every(key => !(key in edits) || Number.isFinite(edits[key]))
        : editKeys.every(key => Number.isFinite(edits[key]))
    )
    if (!valid) throw new GeminiRequestError('INVALID_RESPONSE', 'O Gemini retornou parâmetros fotográficos incompletos ou inválidos.')
    const validated = validateAIAnalysis(data.analysis)
    if (currentAdjustments) {
      const revised = { ...currentAdjustments }
      for (const key of editKeys) if (Number.isFinite(edits[key])) {
        revised[key] = edits[key] === currentAdjustments[key] ? currentAdjustments[key] : validated.recommended_edit[key]
      }
      validated.recommended_edit = revised
    }
    return validated
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof GeminiRequestError) throw error
    if (controller.signal.aborted) throw new GeminiRequestError('TIMEOUT', 'O serviço Gemini demorou demais para responder.')
    throw new GeminiRequestError('NETWORK_ERROR', 'Falha de conexão com o serviço Gemini. Verifique sua internet e tente novamente.')
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}
