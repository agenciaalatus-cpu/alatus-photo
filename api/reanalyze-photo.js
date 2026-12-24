import { buildReanalysisPrompt } from './_photoPrompts.js'
import { GoogleGenAI } from '@google/genai'
import { generateWithFallback } from './_gemini.js'
import { checkRateLimit, validatePhotoPayload, sanitizeInternalError, applySecurityHeaders } from './_security.js'

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb'
    }
  }
}

export default async function handler(req, res) {
  applySecurityHeaders(res)

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' })
  }

  // Rate Limiting Protection
  const rateLimitResult = checkRateLimit(req)
  if (!rateLimitResult.allowed) {
    res.setHeader('Retry-After', String(rateLimitResult.retryAfter))
    return res.status(429).json({
      success: false,
      errorCode: 'RATE_LIMIT_EXCEEDED',
      error: `Muitas requisições simultâneas. Aguarde ${rateLimitResult.retryAfter}s para nova análise.`
    })
  }

  try {
    const rawData = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})
    const validation = validatePhotoPayload(rawData)
    if (!validation.valid) {
      return res.status(validation.status || 400).json({
        success: false,
        error: validation.error
      })
    }

    const apiKey = rawData.apiKey || process.env.GEMINI_API_KEY

    if (!apiKey) {
      return res.status(401).json({ success: false, errorCode: 'NO_API_KEY', error: 'API Key não configurada.' })
    }

    const { base64Image, mimeType, styleProfile, diagnostics } = validation.data
    const currentAdjustments = rawData.currentAdjustments || {}
    const userFeedback = typeof rawData.userFeedback === 'string' ? rawData.userFeedback.slice(0, 500) : ''
    const ai = new GoogleGenAI({ apiKey })

    const prompt = buildReanalysisPrompt(styleProfile, currentAdjustments, userFeedback, diagnostics)

    const response = await generateWithFallback(ai, {
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: base64Image
              }
            }
          ]
        }
      ],
      config: {
        responseMimeType: 'application/json',
      }
    })

    const rawText = response.text || ''
    let parsed
    try {
      parsed = JSON.parse(rawText)
    } catch {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/)
      if (jsonMatch) parsed = JSON.parse(jsonMatch[0])
      else throw new Error('Falha ao decodificar JSON de reanálise')
    }

    return res.status(200).json({ success: true, analysis: parsed, model: response.model })
  } catch (err) {
    const sanitized = sanitizeInternalError(err)
    console.error('Falha na requisição Gemini:', sanitized.errorCode)
    return res.status(sanitized.status).json({
      success: false,
      errorCode: sanitized.errorCode,
      error: sanitized.message
    })
  }
}
