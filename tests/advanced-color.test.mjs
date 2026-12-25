import test from 'node:test'
import assert from 'node:assert/strict'
import { CURVE_CHANNELS,CURVE_INPUTS,normalizeAdvancedColor,parseAdvancedPatch,hasAdvancedPatch,hasAdvancedColor,mergeAdvancedPatch,calibrateAdvancedColor } from '../shared/advancedColor.js'
import { applyAdvancedColor,sampleToneCurve,hslAt,warmProtectionWeight } from '../src/services/advancedColorEngine.ts'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import { hasPixelAdjustments } from '../src/services/exportIntegrity.ts'
import { processSelectivePixels } from '../src/services/selectiveEngine.ts'
import { processCanvasBands } from '../src/services/canvasBands.ts'
import { createMask } from '../src/services/localMasks.ts'
import { createColorPreset,applyColorPreset,normalizeColorPresets,loadColorPresets,saveColorPresets } from '../src/services/colorPresets.ts'
import { mergeAdjustmentGroups,manualChange,applyEditTransaction,sameAdjustments } from '../src/services/workspaceFlow.ts'
import { calibrateAnalysis } from '../src/services/editorialCalibration.ts'
import { measurePixels } from '../src/services/photoDiagnostics.ts'
import { analyzeDiagnosticsLocally,validateAIAnalysis } from '../src/services/imageAnalysisService.ts'
import { buildAnalysisPrompt,buildReanalysisPrompt } from '../api/_photoPrompts.js'
import { requestGeminiAnalysis } from '../src/services/geminiRequest.ts'

const pixels=(...p)=>Uint8ClampedArray.from(p.flat())
const color=(rgba,advanced)=>{const copy=rgba.slice();applyAdvancedColor(copy,advanced);return copy}
const chroma=p=>Math.max(...p.slice(0,3))-Math.min(...p.slice(0,3))
const luma=p=>.2126*p[0]+.7152*p[1]+.0722*p[2]
const diff=(a,b)=>a.slice(0,3).reduce((sum,x,i)=>sum+Math.abs(x-b[i]),0)

test('compatibilidade: cor avançada ausente ou identidade não altera um pixel, nem ativa exportação',()=>{
  const data=pixels([120,90,75,255],[15,50,220,128],[240,5,20,0],[0,0,0,255])
  for(const raw of [undefined,{},normalizeAdvancedColor(null),{skinProtection:100,grading:{shadows:{hue:210}}}]){
    assert.deepEqual(color(data,raw),data)
    assert.equal(hasAdvancedColor(raw),false)
    assert.equal(hasPixelAdjustments({...DEFAULT_ADJUSTMENTS,advancedColor:raw}),false)
  }
  assert.ok(sameAdjustments(DEFAULT_ADJUSTMENTS,{...DEFAULT_ADJUSTMENTS,advancedColor:normalizeAdvancedColor(null)}))
})
test('normaliza números, ignora campos desconhecidos e arrays inadequados, sem modificar entrada',()=>{
  const raw={curves:{rgb:[-10,60,20,200,99],blue:[1,2],hack:[1,2,3,4,5]},hsl:{red:{hue:999,saturation:-999,luminance:'20'},blue:{hue:NaN}},grading:{shadows:{hue:-20,saturation:-10,luminance:120}},skinProtection:999}
  const a=normalizeAdvancedColor(raw)
  assert.deepEqual(a.curves.rgb,[0,60,60,100,100])
  assert.deepEqual(a.curves.blue,CURVE_INPUTS)
  assert.deepEqual(a.hsl.red,{hue:60,saturation:-100,luminance:0})
  assert.deepEqual(a.grading.shadows,{hue:0,saturation:0,luminance:100})
  assert.equal(a.skinProtection,100)
  assert.equal(raw.curves.rgb[0],-10)
  assert.equal(hasAdvancedPatch({hsl:{orange:{hue:'8'}}}),false)
  assert.deepEqual(parseAdvancedPatch({skinProtection:Infinity,curves:{rgb:[1,2,3,4,NaN]}}),{})
})
test('curvas cúbicas não geram reversões nem overshoot, inclusive pontos achatados',()=>{
  for(const points of [[0,25,50,75,100],[5,10,10,90,92],[0,0,85,85,100],[10,10,10,10,10]]){
    let prev=-1
    for(let i=0;i<=1000;i++){const v=sampleToneCurve(points,i/1000);assert.ok(v>=prev-1e-12);assert.ok(v>=points[0]/100&&v<=points[4]/100);prev=v}
    for(let i=0;i<5;i++)assert.ok(Math.abs(sampleToneCurve(points,i/4)-points[i]/100)<1e-10)
  }
})
test('curva RGB modifica luz; canal individual modifica apenas a cor desejada quando desprotegido',()=>{
  const data=pixels([128,128,128,255],[50,100,150,128],[1,2,3,0])
  const bright=color(data,{curves:{rgb:[0,32,65,85,100]}})
  assert.ok(bright[0]>128);assert.equal(bright[0],bright[1]);assert.equal(bright[1],bright[2])
  const blue=color(data,{curves:{blue:[0,35,65,85,100]},skinProtection:0})
  assert.equal(blue[0],128);assert.equal(blue[1],128);assert.ok(blue[2]>128)
  assert.deepEqual(blue.slice(8),data.slice(8));assert.equal(blue[7],128)
})
test('HSL altera a faixa de azul sem afetar cinzas, vermelhos distantes ou alpha',()=>{
  const data=pixels([50,70,190,255],[128,128,128,255],[200,45,45,255],[50,80,190,0])
  const out=color(data,{hsl:{blue:{saturation:-100}},skinProtection:0})
  assert.ok(chroma(out)<chroma(data)/3)
  assert.deepEqual(out.slice(4),data.slice(4))
  const a=normalizeAdvancedColor({hsl:{red:{hue:30},magenta:{hue:-20}}})
  assert.ok(Math.abs(hslAt(a,359.99).hue-hslAt(a,.01).hue)<.01)
  assert.equal(hslAt(a,120).hue,0)
})
test('HSL matiz e luminosidade atuam separadamente, com transição suave',()=>{
  const data=pixels([45,130,180,255])
  const hued=color(data,{hsl:{aqua:{hue:40},blue:{hue:40}},skinProtection:0})
  const lighter=color(data,{hsl:{aqua:{luminance:70},blue:{luminance:70}},skinProtection:0})
  assert.ok(diff(hued,data)>10)
  assert.ok(luma(lighter)>luma(data)+15)
})
test('grading nas sombras não colore realces ou preto/branco absolutos',()=>{
  const data=pixels([50,50,50,255],[210,210,210,255],[0,0,0,255],[255,255,255,255])
  const out=color(data,{grading:{shadows:{hue:210,saturation:90}},skinProtection:0})
  assert.ok(out[2]>out[0]+5)
  assert.deepEqual(out.slice(4),data.slice(4))
  assert.ok(Math.abs(luma(out)-50)<1)
})
test('proteção cromática atenua mudanças em tons quentes claros e escuros sem padronizar luminosidade',()=>{
  for(const rgb of [[196,137,100,255],[90,61,42,255]]){
    const data=pixels(rgb)
    const raw={hsl:{red:{hue:45,saturation:50},orange:{hue:45,saturation:50},yellow:{hue:45,saturation:50}},grading:{midtones:{hue:200,saturation:80},shadows:{hue:200,saturation:80}}}
    const unprotected=color(data,{...raw,skinProtection:0}),protectedColor=color(data,{...raw,skinProtection:100})
    assert.ok(diff(protectedColor,data)<diff(unprotected,data),[rgb,unprotected,protectedColor])
    assert.ok(Math.abs(luma(protectedColor)-luma(unprotected))<1.1)
  }
  assert.equal(warmProtectionWeight(220,.5),0)
  assert.equal(warmProtectionWeight(30,0),0)
})
test('cor avançada é aplicada na renderização com máscaras e detalhes, por bandas igual ao quadro integral',()=>{
  const w=81,h=73,base=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?255:(i*37+Math.floor(i/4)*9)%256)
  const edits={...DEFAULT_ADJUSTMENTS,exposure:.2,noise_reduction:18,sharpness:12,advancedColor:normalizeAdvancedColor({curves:{rgb:[4,23,55,79,98]},hsl:{blue:{saturation:-30,hue:10}},grading:{shadows:{hue:210,saturation:35}}}),masks:[{...createMask('region','mask'),edits:{exposure:.25,sharpness:15}}]}
  const whole=base.slice(),band=base.slice()
  const ctx={getImageData(x,y,w,h){return {data:band.slice(y*w*4,(y+h)*w*4),width:w,height:h}},putImageData(image,x,y,dx,dy,w,h){band.set(image.data.subarray(dy*w*4,(dy+h)*w*4),(y+dy)*w*4)}}
  processSelectivePixels(whole,w,h,edits)
  for(const _ of processCanvasBands(ctx,w,h,edits,500))void _
  assert.notDeepEqual(whole,base);assert.deepEqual(band,whole)
  assert.equal(hasPixelAdjustments({...DEFAULT_ADJUSTMENTS,advancedColor:edits.advancedColor}),true)
})
test('sincronização, edição e desfazer preservam geometria, máscaras e grupos não escolhidos',()=>{
  const source={...DEFAULT_ADJUSTMENTS,advancedColor:normalizeAdvancedColor({hsl:{blue:{hue:12}}})}
  const target={...DEFAULT_ADJUSTMENTS,exposure:.5,rotation:90,masks:[createMask('region','m')]}
  const next=mergeAdjustmentGroups(source,target,['advanced'])
  assert.deepEqual(next.advancedColor,source.advancedColor);assert.notEqual(next.advancedColor,source.advancedColor)
  assert.equal(next.exposure,.5);assert.equal(next.rotation,90);assert.deepEqual(next.masks,target.masks)
  assert.deepEqual(mergeAdjustmentGroups(source,target,['color']),target)
  const p={id:'p',userAdjustments:target},change=manualChange(p,next)
  assert.ok(change)
  const tx={label:'Cor',at:1,changes:[change]}
  assert.deepEqual(applyEditTransaction(applyEditTransaction([p],tx,'redo'),tx,'undo')[0].userAdjustments,target)
})
test('presets armazenam somente estilo, cópia independente, sem exposição, WB, detalhes ou máscaras',()=>{
  const source={...DEFAULT_ADJUSTMENTS,contrast:15,saturation:9,vibrance:11,exposure:2,temperature:900,rotation:90,sharpness:25,masks:[createMask('region','a')],advancedColor:normalizeAdvancedColor({grading:{highlights:{hue:45,saturation:20}}})}
  const preset=createColorPreset('a',' Aviva Church ',source)
  assert.equal(preset.name,'Aviva Church')
  assert.deepEqual(Object.keys(preset.color).sort(),['advancedColor','contrast','saturation','vibrance'])
  const target={...DEFAULT_ADJUSTMENTS,exposure:.3,temperature:-80,rotation:-90,masks:[createMask('region','b')]}
  const out=applyColorPreset(preset,target)
  assert.equal(out.exposure,.3);assert.equal(out.temperature,-80);assert.equal(out.rotation,-90);assert.equal(out.sharpness,0);assert.deepEqual(out.masks,target.masks)
  assert.deepEqual(out.advancedColor,preset.color.advancedColor);assert.notEqual(out.advancedColor,preset.color.advancedColor)
  const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)}
  saveColorPresets(storage,[preset])
  assert.deepEqual(loadColorPresets(storage),[preset])
  assert.deepEqual(normalizeColorPresets([null,{},preset,preset]),[preset])
  assert.deepEqual(loadColorPresets({getItem:()=>'{'}),[])
  assert.throws(()=>saveColorPresets({setItem:()=>{throw Error('quota')}},[preset]))
})
test('Gemini automático: intensidade, caps e proteção em perfil retrato/produto, sem mudança a 0%',()=>{
  const raw={curves:{rgb:[20,40,70,95,100]},hsl:{orange:{hue:60,saturation:100,luminance:100}},grading:{shadows:{hue:225,saturation:100,luminance:100}},skinProtection:0}
  assert.equal(calibrateAdvancedColor(raw,0,'portrait',true),undefined)
  const out=calibrateAdvancedColor(raw,100,'portrait',true)
  assert.equal(out.curves.rgb[0],8);assert.equal(out.hsl.orange.hue,6)
  assert.equal(out.grading.shadows.saturation,10);assert.equal(out.skinProtection,80)
  assert.equal(calibrateAdvancedColor(raw,100,'product').grading.shadows.saturation,4)
  const sample=pixels([240,240,240,255],[130,130,130,255],[45,45,45,255])
  const d=measurePixels(sample),analysis=analyzeDiagnosticsLocally(d,'natural')
  const result=calibrateAnalysis({...analysis,recommended_edit:{...DEFAULT_ADJUSTMENTS,advancedColor:normalizeAdvancedColor(raw)},simulated:false},d,'natural',0,sample)
  assert.equal(result.recommended_edit.advancedColor,undefined)
})
test('Gemini e reanálise parcial: preserva campos e aceita apenas dados válidos',async()=>{
  const initial=normalizeAdvancedColor({curves:{rgb:[0,24,58,75,100]},hsl:{blue:{hue:12,saturation:20}},grading:{shadows:{hue:200,saturation:30}},skinProtection:75})
  const merged=mergeAdvancedPatch(initial,{hsl:{blue:{saturation:0,hue:'bad'},orange:{hue:7}}})
  assert.equal(merged.hsl.blue.saturation,0);assert.equal(merged.hsl.blue.hue,12);assert.deepEqual(merged.curves,initial.curves);assert.deepEqual(merged.grading,initial.grading)
  const current={...DEFAULT_ADJUSTMENTS,rotation:90,advancedColor:initial}
  const oldFetch=globalThis.fetch
  try{
    globalThis.fetch=async()=>new Response(JSON.stringify({success:true,model:'gemini-2.5-flash',analysis:{recommended_edit:{advancedColor:{hsl:{blue:{saturation:0}}}}}}),{status:200})
    const result=await requestGeminiAnalysis('/api/reanalyze-photo',{},undefined,current)
    assert.equal(result.recommended_edit.rotation,90);assert.equal(result.recommended_edit.advancedColor.hsl.blue.saturation,0);assert.equal(result.recommended_edit.advancedColor.hsl.blue.hue,12)
    globalThis.fetch=async()=>new Response(JSON.stringify({success:true,analysis:{recommended_edit:{exposure:.4}}}),{status:200})
    const result2=await requestGeminiAnalysis('/api/reanalyze-photo',{},undefined,current)
    assert.deepEqual(result2.recommended_edit.advancedColor,initial)
    globalThis.fetch=async()=>new Response(JSON.stringify({success:true,analysis:{recommended_edit:{advancedColor:{hsl:{blue:{saturation:'bad'}}}}}}),{status:200})
    await assert.rejects(requestGeminiAnalysis('/api/reanalyze-photo',{},undefined,current),{code:'INVALID_RESPONSE'})
  }finally{globalThis.fetch=oldFetch}
  assert.ok(validateAIAnalysis({recommended_edit:{...DEFAULT_ADJUSTMENTS,advancedColor:initial}}).recommended_edit.advancedColor)
  assert.match(buildAnalysisPrompt('natural',''),/advancedColor é OPCIONAL/)
  const prompt=buildReanalysisPrompt('natural',{...current,advancedColor:{hsl:{blue:{hue:9},malicious:{hue:'injection'}}}},'ajuste azul')
  assert.match(prompt,/"blue":\{"hue":9\}/);assert.doesNotMatch(prompt,/injection/)
})
