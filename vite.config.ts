import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { GoogleGenAI } from '@google/genai'

import { generateWithFallback } from './api/_gemini.js'
import { buildAnalysisPrompt, buildReanalysisPrompt } from './api/_photoPrompts.js'
import { sanitizeInternalError } from './api/_security.js'

// Backend proxy plugin to securely handle Gemini API calls
function geminiApiPlugin() {
  return {
    name: 'gemini-api-server',
    configureServer(server: any) {
      server.middlewares.use(async (req: any, res: any, next: any) => {
        if (req.url === '/api/config' && req.method === 'GET') {
          const env = loadEnv('', process.cwd(), '')
          const hasEnvKey = Boolean(env.GEMINI_API_KEY || process.env.GEMINI_API_KEY)
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ hasEnvKey }))
          return
        }

        if (req.url === '/api/test-key' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: any) => { body += chunk })
          req.on('end', async () => {
            try {
              const data = body ? JSON.parse(body) : {}
              const env = loadEnv('', process.cwd(), '')
              const apiKey = data.apiKey || env.GEMINI_API_KEY || process.env.GEMINI_API_KEY

              if (!apiKey) {
                res.statusCode = 400
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ success: false, error: 'Chave Gemini API não informada.' }))
                return
              }

              const ai = new GoogleGenAI({ apiKey })
              const response = await generateWithFallback(ai, {
                contents: 'Responda apenas: OK',
              })

              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ success: true, message: 'Chave API válida e conectada ao Gemini!', responseText: response.text }))
            } catch (err: any) {
              const safe = sanitizeInternalError(err)
              res.statusCode = safe.status
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ success: false, errorCode: safe.errorCode, error: safe.message }))
            }
          })
          return
        }

        if (req.url === '/api/analyze-photo' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: any) => { body += chunk })
          req.on('end', async () => {
            try {
              const data = JSON.parse(body)
              const env = loadEnv('', process.cwd(), '')
              const apiKey = data.apiKey || env.GEMINI_API_KEY || process.env.GEMINI_API_KEY

              if (!apiKey) {
                res.statusCode = 401
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ 
                  error: 'NO_API_KEY', 
                  message: 'API Key do Gemini não encontrada no servidor nem nas configurações.' 
                }))
                return
              }

              const { base64Image, mimeType, styleProfile, customInstruction, diagnostics } = data
              if (!base64Image) {
                res.statusCode = 400
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ error: 'Nenhuma imagem enviada para análise.' }))
                return
              }

              const ai = new GoogleGenAI({ apiKey })

              const systemPrompt = buildAnalysisPrompt(styleProfile, customInstruction, diagnostics)

              const response = await generateWithFallback(ai, {
                contents: [
                  {
                    role: 'user',
                    parts: [
                      { text: systemPrompt },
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
              let parsed: any
              try {
                parsed = JSON.parse(rawText)
              } catch (parseErr) {
                const jsonMatch = rawText.match(/\{[\s\S]*\}/)
                if (jsonMatch) {
                  parsed = JSON.parse(jsonMatch[0])
                } else {
                  throw new Error('Falha ao interpretar resposta estruturada da IA')
                }
              }

              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ success: true, analysis: parsed, model: response.model }))
            } catch (err: any) {
              const safe = sanitizeInternalError(err)
              res.statusCode = safe.status
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ success: false, errorCode: safe.errorCode, error: safe.message }))
            }
          })
          return
        }

        if (req.url === '/api/reanalyze-photo' && req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: any) => { body += chunk })
          req.on('end', async () => {
            try {
              const data = JSON.parse(body)
              const env = loadEnv('', process.cwd(), '')
              const apiKey = data.apiKey || env.GEMINI_API_KEY || process.env.GEMINI_API_KEY

              if (!apiKey) {
                res.statusCode = 401
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ error: 'NO_API_KEY', message: 'API Key não configurada.' }))
                return
              }

              const { base64Image, mimeType, currentAdjustments, userFeedback, styleProfile, diagnostics } = data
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
              let parsed: any
              try {
                parsed = JSON.parse(rawText)
              } catch (parseErr) {
                const jsonMatch = rawText.match(/\{[\s\S]*\}/)
                if (jsonMatch) parsed = JSON.parse(jsonMatch[0])
                else throw new Error('Falha ao decodificar JSON de reanálise')
              }

              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ success: true, analysis: parsed, model: response.model }))
            } catch (err: any) {
              const safe = sanitizeInternalError(err)
              res.statusCode = safe.status
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ success: false, errorCode: safe.errorCode, error: safe.message }))
            }
          })
          return
        }

        next()
      })
    }
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    geminiApiPlugin()
  ],
})
