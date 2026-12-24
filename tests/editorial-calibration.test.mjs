import test from 'node:test'
import assert from 'node:assert/strict'
import { PHOTO_PROFILES, normalizeProfile } from '../shared/photoProfiles.js'
import { validatePhotoPayload } from '../api/_security.js'
import { buildAnalysisPrompt, buildReanalysisPrompt, sanitizeDiagnostics } from '../api/_photoPrompts.js'
import { measurePixels } from '../src/services/photoDiagnostics.ts'
import { calibrateAnalysis, recommendLocal, sliderKeys } from '../src/services/editorialCalibration.ts'
import { planBatchHarmony } from '../src/services/batchHarmony.ts'
import { analyzeDiagnosticsLocally, validateAIAnalysis } from '../src/services/imageAnalysisService.ts'
import { DEFAULT_ADJUSTMENTS, SAFE_BOUNDS } from '../src/types/photo.ts'
import { applyPhotographicTone } from '../src/services/photographicEngine.ts'
import { GeminiService } from '../src/services/geminiService.ts'

const pixels = (...groups) => Uint8ClampedArray.from(groups.flatMap(([n,rgb]) => Array.from({length:n},()=>[...rgb,255]).flat()))
const normal = measurePixels(pixels([20,[60,60,60]],[60,[128,128,128]],[20,[200,200,200]]))
const led = measurePixels(pixels([70,[18,10,45]],[20,[35,40,140]],[10,[245,210,250]]))
const product = measurePixels(pixels([25,[70,75,85]],[75,[250,250,250]]))
const raw = (edits={}, fields={}) => ({
  image_type:'portrait', environment:'studio',
  lighting:{quality:'soft',temperature:'neutral',exposure:0},
  subject:{people:true,skin_visible:true},
  composition:{quality:'good',crop_recommended:false,straighten_degrees:0},
  recommended_edit:{...DEFAULT_ADJUSTMENTS,...edits}, style:'natural', confidence:.9,
  reasoning_summary:'Teste', ...fields
})
const scene = (id, edits, diagnostics=normal, fields={},status='completed') => ({
  id,status,analysis: {...raw(edits,fields),diagnostics}
})

test('12 perfis aceitos pelo backend e com diretrizes específicas', () => {
  assert.equal(Object.keys(PHOTO_PROFILES).length,12)
  for (const [id,profile] of Object.entries(PHOTO_PROFILES)) {
    const payload = validatePhotoPayload({base64Image:'dGVzdA==',mimeType:'image/png',styleProfile:id})
    assert.equal(payload.data.styleProfile,id)
    assert.ok(buildAnalysisPrompt(id,'',normal).includes(profile.direction))
  }
  assert.equal(normalizeProfile('__proto__'),'natural')
  assert.equal(normalizeProfile('unknown'),'natural')
})

test('diagnóstico mede quantis, sombras, realces e clipping sem confundir transparência', () => {
  const d = measurePixels(Uint8ClampedArray.from([0,0,0,255,128,128,128,255,255,255,255,255,255,0,0,0]))
  assert.deepEqual([d.p05,d.p50,d.p95],[0,128,255])
  assert.equal(d.shadowRatio,1/3)
  assert.equal(d.highlightRatio,1/3)
  assert.equal(d.clippedRatio,1/3)
  assert.equal(d.neutralRatio,1/3)
})

test('dominante quente exige evidência quase neutra; iluminação LED não recebe neutralização forçada', () => {
  const warm = measurePixels(pixels([100,[140,130,118]]))
  const cool = measurePixels(pixels([100,[118,130,140]]))
  assert.ok(recommendLocal(warm,'natural').temperature < 0)
  assert.ok(recommendLocal(cool,'natural').temperature > 0)
  assert.equal(recommendLocal(led,'stage').temperature,0)
})

test('produto high-key mantém exposição e fundo claro', () => {
  const a = recommendLocal(product,'product')
  assert.equal(a.exposure,0)
  assert.equal(a.highlights,0)
  assert.ok(a.saturation <= 0)
  const buf = pixels([1,[250,250,250]])
  applyPhotographicTone(buf,a)
  assert.ok(buf[0] >= 244)
})

test('cena palco mantém escuro intencional, realces protegidos, nitidez moderada', () => {
  const a = recommendLocal(led,'stage')
  assert.ok(a.exposure <= .35)
  assert.ok(a.shadows <= 12)
  assert.ok(a.sharpness <= 10)
  assert.equal(a.temperature,0)
  const d = calibrateAnalysis(raw({exposure:2,shadows:100,temperature:1000,tint:50,sharpness:100,whites:100}),led,'stage',100)
  assert.ok(d.recommended_edit.exposure <= .65)
  assert.ok(d.recommended_edit.shadows <= 32)
  assert.ok(d.recommended_edit.temperature <= 160)
  assert.ok(d.recommended_edit.sharpness <= 20)
})

test('foto natural claramente subexposta abre luz, equilibrada fica sem ganho de exposição', () => {
  const dark = measurePixels(pixels([100,[50,50,50]]))
  assert.ok(recommendLocal(dark,'natural').exposure >= .5)
  assert.equal(recommendLocal(normal,'natural').exposure,0)
})

test('correção neutra equilibrada não injeta look criativo', () => {
  assert.deepEqual(recommendLocal(normal,'neutral'), DEFAULT_ADJUSTMENTS)
})

test('calibração reduz exageros em pele e clipping, sem alterar composição/arquivo', () => {
  const a = raw({exposure:2,highlights:70,whites:90,saturation:50,vibrance:50,sharpness:100,tint:50,rotation:23})
  const d = measurePixels(pixels([20,[255,255,255]],[80,[140,140,140]]))
  const res = calibrateAnalysis(a,d,'portrait',100)
  assert.ok(res.recommended_edit.exposure <= .3)
  assert.ok(res.recommended_edit.highlights <= 0 && res.recommended_edit.whites <= 0)
  assert.ok(res.recommended_edit.saturation <= 8 && res.recommended_edit.sharpness <= 22)
  assert.equal(res.recommended_edit.rotation,0)
  assert.equal(a.recommended_edit.rotation,23)
  assert.equal(res.simulated,undefined)
})

test('intensidade zero é neutra; 50% reduz amplitude sem mudar origem', () => {
  const a = raw({exposure:.6,contrast:20,saturation:8,temperature:100},{simulated:true})
  const full = calibrateAnalysis(a,normal,'natural',100), half = calibrateAnalysis(a,normal,'natural',50)
  assert.equal(half.recommended_edit.exposure,full.recommended_edit.exposure/2)
  assert.equal(half.recommended_edit.contrast,full.recommended_edit.contrast/2)
  assert.equal(half.simulated,true)
  assert.deepEqual(calibrateAnalysis(a,normal,'natural',0).recommended_edit,DEFAULT_ADJUSTMENTS)
})

test('limites finitos em todos os perfis e nos extremos de luminosidade', () => {
  for (const style of Object.keys(PHOTO_PROFILES)) for (const d of [normal,led,product,measurePixels([])]) {
    const a = calibrateAnalysis(analyzeDiagnosticsLocally(d,style),d,style,100)
    for (const key of sliderKeys) {
      assert.ok(Number.isFinite(a.recommended_edit[key]))
      assert.ok(a.recommended_edit[key]>=SAFE_BOUNDS[key].min && a.recommended_edit[key]<=SAFE_BOUNDS[key].max)
    }
    assert.equal(a.simulated,true)
    assert.equal(a.image_type,'other')
    assert.equal(a.subject.people,false)
  }
})

test('harmonização suave aproxima contraste e cor sem copiar exposição, sombras, ruído ou geometria', () => {
  const a=scene('a',{contrast:2,saturation:-5,vibrance:3,temperature:-60,tint:-4,exposure:.25,shadows:12,noise_reduction:20,rotation:10})
  const b=scene('b',{contrast:22,saturation:8,vibrance:15,temperature:80,tint:10,exposure:-.4,shadows:5,noise_reduction:8})
  const plan=planBatchHarmony([a,b])
  assert.equal(plan.size,2)
  const after=plan.get('a')
  assert.ok(after.recommended_edit.contrast>2 && after.recommended_edit.contrast<=6)
  assert.ok(after.recommended_edit.temperature > -60 && after.recommended_edit.temperature<=-30)
  for (const k of ['exposure','shadows','noise_reduction','rotation']) assert.equal(after.recommended_edit[k],a.analysis.recommended_edit[k])
  assert.ok(after.harmonized)
  assert.equal(a.analysis.recommended_edit.contrast,2)
  assert.deepEqual(plan,planBatchHarmony([b,a]))
})

test('harmonização não mistura origens, cenas diferentes, fotos incompletas ou sem medição', () => {
  const a=scene('a',{contrast:2})
  for (const b of [
    scene('b',{contrast:22},led),
    scene('b',{contrast:22},normal,{environment:'night'}),
    scene('b',{contrast:22},normal,{simulated:true}),
    scene('b',{contrast:22},normal,{style:'product'}),
    scene('b',{contrast:22},normal,{},'waiting'),
    scene('b',{contrast:22},undefined,{diagnostics:undefined},'error')
  ]) assert.equal(planBatchHarmony([a,b]).size,0)
})

test('luz cênica e mista nunca sincroniza balanço de branco', () => {
  const a=scene('a',{contrast:2,temperature:-120,tint:-8},led,{style:'stage',environment:'mixed'})
  const b=scene('b',{contrast:22,temperature:120,tint:8},led,{style:'stage',environment:'mixed'})
  const plan=planBatchHarmony([a,b])
  assert.equal(plan.get('a').recommended_edit.temperature,-120)
  assert.equal(plan.get('b').recommended_edit.tint,8)
})

test('medição sanitizada, campos injetados ignorados, texto limitado', () => {
  const sanitized = sanitizeDiagnostics({...normal,ignoreMe:'secret',clippedRatio:99})
  assert.equal(sanitized.clippedRatio,1)
  assert.equal(sanitized.ignoreMe,undefined)
  assert.equal(sanitizeDiagnostics({...normal,p50:-20}),undefined)
  const prompt = buildAnalysisPrompt('stage','x'.repeat(900),{...normal,ignoreMe:'secret'})
  assert.ok(prompt.includes('LED'))
  assert.ok(prompt.includes('p50'))
  assert.ok(!prompt.includes('secret'))
  assert.ok(!prompt.includes('x'.repeat(501)))
})

test('reanálise recebe valores absolutos e preserva os controles não relacionados', () => {
  const prompt = buildReanalysisPrompt('portrait',{exposure:.3,undefinedKey:'secret'},'Menos amarelo',normal)
  assert.ok(prompt.includes('ABSOLUTOS'))
  assert.ok(prompt.includes('"exposure":0.3'))
  assert.ok(!prompt.includes('secret'))
  const local=GeminiService.applyLocalReanalysis({...DEFAULT_ADJUSTMENTS,contrast:12,temperature:80},'Menos amarelo',raw())
  assert.equal(local.recommended_edit.temperature,-20)
  assert.equal(local.recommended_edit.contrast,12)
  assert.equal(local.simulated,true)
  assert.throws(()=>GeminiService.applyLocalReanalysis(DEFAULT_ADJUSTMENTS,'remover pessoa'),/não interpreta/)
})

test('Gemini aceita categoria profissional produto e mantém origem remota', () => {
  const result = validateAIAnalysis(raw({}, {image_type:'product',subject:{people:false,skin_visible:false}}))
  assert.equal(result.image_type,'product')
  assert.equal(result.simulated,undefined)
})
