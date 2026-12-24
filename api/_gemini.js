import { sanitizeInternalError } from './_security.js'

export const CANDIDATE_MODELS = [
  'gemini-2.5-flash',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3-flash-preview',
  'gemini-2.5-pro'
]

export async function generateWithFallback(ai, requestConfig) {
  let lastErr = null
  let quotaError = null
  for (const model of CANDIDATE_MODELS) {
    try {
      const response = await ai.models.generateContent({
        ...requestConfig,
        model
      })
      return { text: response.text, model }
    } catch (err) {
      lastErr = err
      const safeError = sanitizeInternalError(err)
      console.warn(`Tentativa com ${model} falhou:`, safeError.errorCode)
      // An invalid credential will not be repaired by trying another model.
      if (safeError.errorCode === 'INVALID_API_KEY') throw err
      // A quota error is more useful than a subsequent unavailable-model error.
      if (safeError.errorCode === 'QUOTA_EXCEEDED') quotaError = err
    }
  }
  throw quotaError || lastErr
}
