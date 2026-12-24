import test from 'node:test'
import assert from 'node:assert/strict'
import { GeminiRun } from '../src/services/geminiRun.ts'
import { GeminiRequestError, requestGeminiAnalysis } from '../src/services/geminiRequest.ts'
import { GeminiService } from '../src/services/geminiService.ts'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import { generateWithFallback } from '../api/_gemini.js'
import { sanitizeInternalError } from '../api/_security.js'
import sharp from 'sharp'

const quota = () => new GeminiRequestError('QUOTA_EXCEEDED', 'Cota Gemini excedida')
const fail = async () => { throw quota() }
const abortError = { name: 'AbortError' }
const tick = () => new Promise(resolve => setImmediate(resolve))
function setup() {
  const asks = [], statuses = []
  let choose
  const run = new GeminiRun(request => {
    asks.push(request)
    return new Promise(resolve => { choose = resolve })
  }, status => statuses.push(status))
  return { run, asks, statuses, choose: value => choose(value) }
}
const validData = () => ({ success: true, analysis: { recommended_edit: { ...DEFAULT_ADJUSTMENTS }, reasoning_summary: 'Teste' } })
function mockFetch(t, fn) { t.mock.method(globalThis, 'fetch', fn) }
function json(data, status = 200) { return new Response(JSON.stringify(data), { status }) }

test('successful preflight automatically enables remote analysis, no consent required', async () => {
  const { run, asks, statuses } = setup()
  await run.preflight(async () => {})
  assert.equal(await run.execute(async () => 'gemini', () => assert.fail('local must not run')), 'gemini')
  assert.equal(asks.length, 0)
  assert.deepEqual(statuses.map(s => s.phase), ['checking','gemini'])
})

test('preflight rejects remote failure until user explicitly consents to local', async () => {
  const { run, asks, choose } = setup()
  const pending = run.preflight(fail)
  await tick()
  assert.equal(run.mode, 'awaiting')
  assert.equal(asks.length, 1)
  assert.equal(asks[0].stage, 'preflight')
  let localCalls = 0
  const work = run.execute(() => assert.fail('remote must not run'), () => ++localCalls)
  await tick()
  assert.equal(localCalls, 0)
  choose(true)
  await pending
  assert.equal(await work, 1)
  assert.equal(run.mode, 'local')
})

test('declining preflight stops processing without invoking either engine', async () => {
  const { run, choose } = setup()
  const pending = assert.rejects(run.preflight(fail), abortError)
  await tick()
  choose(false)
  await pending
  await assert.rejects(run.execute(() => assert.fail(), () => assert.fail()), abortError)
  assert.equal(run.mode, 'stopped')
})

test('multiple concurrent Gemini failures ask only once, local workers wait for approval', async () => {
  const { run, asks, choose } = setup()
  await run.preflight(async () => {})
  let localCalls = 0
  const work = [run.execute(fail, () => ++localCalls), run.execute(fail, () => ++localCalls)]
  await tick()
  assert.equal(asks.length, 1)
  assert.equal(asks[0].stage, 'analysis')
  const next = run.execute(() => assert.fail('new remote call after failure'), () => ++localCalls)
  await tick()
  assert.equal(localCalls, 0)
  choose(true)
  await Promise.all([...work, next])
  assert.equal(localCalls, 3)
  assert.equal(asks.length, 1)
})

test('declining mid-batch preserves completed remote work and stops unfinished work', async () => {
  const { run, asks, choose } = setup()
  await run.preflight(async () => {})
  const finished = await run.execute(async () => 'edited by Gemini', () => assert.fail())
  let finishRemote
  const remote = run.execute(() => new Promise(resolve => { finishRemote = resolve }), () => assert.fail())
  const remoteResult = assert.rejects(remote, abortError)
  const failed = assert.rejects(run.execute(fail, () => assert.fail()), abortError)
  await tick()
  finishRemote('another successful remote response')
  await tick()
  choose(false)
  await Promise.all([failed, remoteResult])
  assert.equal(asks.length, 1)
  assert.equal(finished, 'edited by Gemini')
})

test('a successful in-flight Gemini response remains Gemini after local consent', async () => {
  const { run, choose } = setup()
  await run.preflight(async () => {})
  let finishRemote
  const remote = run.execute(() => new Promise(resolve => { finishRemote = resolve }), () => assert.fail())
  const failed = run.execute(fail, () => 'local')
  await tick()
  choose(true)
  finishRemote('remote')
  assert.equal(await remote, 'remote')
  assert.equal(await failed, 'local')
})

test('cancel while awaiting consent cannot start local processing', async () => {
  const { run, choose } = setup()
  const pending = assert.rejects(run.preflight(fail), abortError)
  await tick()
  run.stop()
  await pending
  choose(true)
  await assert.rejects(run.execute(() => assert.fail(), () => assert.fail()), abortError)
  assert.equal(run.mode, 'stopped')
})

test('local photo decoding errors do not grant or request heuristic fallback', async () => {
  const { run, asks } = setup()
  await run.preflight(async () => {})
  await assert.rejects(run.execute(async () => { throw new Error('Invalid image') }, () => assert.fail()), /Invalid image/)
  assert.equal(asks.length, 0)
})

test('local consent applies only to the current run', async () => {
  const first = setup()
  const pending = first.run.preflight(fail)
  await tick()
  first.choose(true)
  await pending
  const second = setup()
  await second.run.preflight(async () => {})
  assert.equal(second.run.mode, 'gemini')
  assert.equal(second.asks.length, 0)
})

test('connection test uses same image endpoint, valid synthetic PNG and server key fallback', async t => {
  let calls = 0
  mockFetch(t, async (endpoint, options) => {
    calls++
    assert.equal(endpoint, '/api/analyze-photo')
    const body = JSON.parse(options.body)
    assert.equal(body.apiKey, undefined)
    assert.equal(body.mimeType, 'image/png')
    assert.equal(body.filename, 'alatus-connection-test.png')
    const meta = await sharp(Buffer.from(body.base64Image,'base64')).metadata()
    assert.deepEqual([meta.width,meta.height,meta.format], [96,64,'png'])
    return json(validData())
  })
  await GeminiService.checkConnection('  ')
  assert.equal(calls, 1)
})

test('manual connection test and preflight reject missing credentials', async t => {
  mockFetch(t, async () => json({ success: false, errorCode: 'NO_API_KEY' }, 401))
  await assert.rejects(GeminiService.checkConnection(), { code: 'NO_API_KEY' })
  assert.equal((await GeminiService.testApiKey('')).success, false)
})

test('HTTP success with incomplete analysis is rejected, not reported as Gemini', async t => {
  mockFetch(t, async () => json({ success: true, analysis: { recommended_edit: {} } }))
  await assert.rejects(GeminiService.checkConnection(), { code: 'INVALID_RESPONSE' })
})

test('HTML error response is not marked connected', async t => {
  mockFetch(t, async () => new Response('<html>gateway error</html>', {status: 502}))
  await assert.rejects(GeminiService.checkConnection(), { code: 'SERVICE_ERROR' })
})

test('Gemini errors expose safe reason codes, not provider messages or API keys', async t => {
  for (const [status, errorCode, expected] of [[401, 'INVALID_API_KEY', 'INVALID_API_KEY'], [429, 'QUOTA_EXCEEDED', 'QUOTA_EXCEEDED'], [429,'RATE_LIMIT_EXCEEDED','RATE_LIMIT_EXCEEDED'], [404,'MODEL_UNAVAILABLE','ENDPOINT_UNAVAILABLE']]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => json({ errorCode, error: 'SECRET_KEY' }, status))
    await assert.rejects(GeminiService.checkConnection(), error => error.code === expected && !error.message.includes('SECRET_KEY'))
    mock.mock.restore()
  }
})

test('network failures and user cancellations are distinct', async t => {
  mockFetch(t, async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(GeminiService.checkConnection(), { code: 'NETWORK_ERROR' })
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(GeminiService.checkConnection('',controller.signal), abortError)
})

test('timeout is reported as Gemini failure instead of user cancellation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  mockFetch(t, async (_url, {signal}) => new Promise((_resolve,reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {once:true})
  }))
  const pending = assert.rejects(GeminiService.checkConnection(), { code: 'TIMEOUT' })
  t.mock.timers.tick(60_000)
  await pending
})

test('partial reanalysis retains existing untouched adjustments and remains remote', async t => {
  mockFetch(t, async () => json({ success: true, analysis: { recommended_edit: { contrast: 7 } } }))
  const result = await requestGeminiAnalysis('/api/reanalyze-photo', {}, undefined, { ...DEFAULT_ADJUSTMENTS, exposure: .4 })
  assert.equal(result.recommended_edit.exposure, .4)
  assert.equal(result.recommended_edit.contrast, 7)
  assert.equal(result.simulated, undefined)
})

test('explicit heuristic reanalysis is marked as local', async () => {
  const { run, choose } = setup()
  const pending = run.preflight(fail)
  await tick()
  choose(true)
  await pending
  const result = await run.execute(() => assert.fail(), () => GeminiService.applyLocalReanalysis(DEFAULT_ADJUSTMENTS, 'mais clara'))
  assert.equal(result.simulated, true)
  assert.ok(result.recommended_edit.exposure > 0)
})

test('provider error routing preserves quota and avoids repeated attempts for invalid credentials', async () => {
  let attempts = 0
  const ai = { models: { generateContent: async () => {
    attempts++
    throw Object.assign(new Error('API_KEY_INVALID'), {status:400})
  } } }
  await assert.rejects(generateWithFallback(ai, {}), /API_KEY_INVALID/)
  assert.equal(attempts, 1)
  attempts = 0
  ai.models.generateContent = async () => {
    attempts++
    throw attempts === 1 ? Object.assign(new Error('RESOURCE_EXHAUSTED'), {status:429}) : Object.assign(new Error('NOT_FOUND'), {status:404})
  }
  await assert.rejects(generateWithFallback(ai, {}), error => sanitizeInternalError(error).errorCode === 'QUOTA_EXCEEDED')
})

test('Backend informa modelo realmente selecionado após fallback; resposta não decide o modelo',async()=>{
  const seen=[]
  const ai={models:{async generateContent({model}){seen.push(model);if(seen.length===1)throw new Error('model unavailable');return {text:'ok',model:'not-trusted'}}}}
  const result=await generateWithFallback(ai,{})
  assert.equal(result.model,seen[1]);assert.equal(result.text,'ok')
})
