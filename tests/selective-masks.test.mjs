import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import { createMask, normalizeMasks, parseGeminiMasks, maskWeight, maskCoordinateMapper, scaleSuggestedMasks, MAX_MASKS, suggestTonalMasks, selectMasksForAutomaticEdit } from '../src/services/localMasks.ts'
import { processSelectivePixels, processingHalo } from '../src/services/selectiveEngine.ts'
import { processCanvasBands } from '../src/services/canvasBands.ts'
import { hasPixelAdjustments,outputDimensions } from '../src/services/exportIntegrity.ts'
import { manualChange,mergeAdjustmentGroups,pushEdit,emptyTimeline,stepTimeline,applyEditTransaction } from '../src/services/workspaceFlow.ts'
import { requestGeminiAnalysis } from '../src/services/geminiRequest.ts'
import { analyzeDiagnosticsLocally } from '../src/services/imageAnalysisService.ts'
import { measurePixels } from '../src/services/photoDiagnostics.ts'
import { buildAnalysisPrompt } from '../api/_photoPrompts.js'

const radial=(edits={},override={})=>({...createMask('region','region1'),regions:[{cx:.4,cy:.5,rx:.25,ry:.3}],edits,...override})
const rgba=(w,h,r,g,b)=>Uint8ClampedArray.from({length:w*h*4},(_,i)=>[r,g,b,255][i%4])
const pixel=(data,w,x,y)=>Array.from(data.slice((y*w+x)*4,(y*w+x)*4+4))
const withMasks=(...masks)=>({...DEFAULT_ADJUSTMENTS,masks})
const canvas=(data,_width)=>({
  getImageData(x,y,w,h){return {data:data.slice(y*w*4,(y+h)*w*4),width:w,height:h}},
  putImageData(image,x,y,dx,dy,w,h){data.set(image.data.subarray(dy*w*4,(dy+h)*w*4),(y+dy)*w*4)}
})

test('Máscara radial: centro recebe exposição, borda suaviza e fora fica idêntico',()=>{
  const w=101,h=101,base=rgba(w,h,90,95,100),data=base.slice()
  const mask=radial({exposure:.6})
  processSelectivePixels(data,w,h,withMasks(mask))
  const y=50
  assert.ok(pixel(data,w,40,y)[0]>90)
  assert.ok(pixel(data,w,58,y)[0]>90&&pixel(data,w,58,y)[0]<pixel(data,w,40,y)[0])
  assert.deepEqual(pixel(data,w,99,y),pixel(base,w,99,y))
  assert.deepEqual(pixel(data,w,0,y),pixel(base,w,0,y))
})
test('Assunto e fundo invertido são complementares, sem soma maior que opacidade',()=>{
  const m=radial({}, {regions:[{cx:.3,cy:.5,rx:.2,ry:.3},{cx:.6,cy:.5,rx:.2,ry:.3}]})
  for(let x=0;x<=1;x+=.01){
    const a=maskWeight(m,x,.5,100,110,120)
    const b=maskWeight({...m,invert:true},x,.5,100,110,120)
    assert.ok(Math.abs(a+b-1)<1e-9)
  }
  assert.equal(maskWeight({...m,invert:true},.8,.5,100,110,120,0),0)
})
test('Sombras e realces usam luminância original e não tocam faixa oposta',()=>{
  const shadow={...createMask('shadows','s'),edits:{exposure:.4}}
  const highlight={...createMask('highlights','h'),edits:{highlights:-25}}
  assert.equal(maskWeight(shadow,.5,.5,20,20,20),1)
  assert.equal(maskWeight(shadow,.5,.5,240,240,240),0)
  assert.equal(maskWeight(highlight,.5,.5,20,20,20),0)
  assert.equal(maskWeight(highlight,.5,.5,250,250,250),1)
  const data=Uint8ClampedArray.from([28,28,28,255,245,245,245,255])
  processSelectivePixels(data,2,1,withMasks(shadow))
  assert.ok(data[0]>28);assert.equal(data[4],245)
})
test('Cores quentes não são máscara de pele: cinza e azul ficam fora; tons quentes têm peso',()=>{
  const mask=createMask('warm-colors','warm')
  assert.equal(maskWeight(mask,.5,.5,120,120,120),0)
  assert.equal(maskWeight(mask,.5,.5,40,50,225),0)
  assert.ok(maskWeight(mask,.5,.5,170,115,75)>.3)
})
test('Só máscaras habilitadas com ajuste diferente de zero entram no render e exportação',()=>{
  const original=rgba(19,17,110,120,130);original[3]=0
  for(const mask of [radial({}),radial({exposure:.4},{enabled:false}),radial({exposure:.4},{opacity:0})]){
    const a=withMasks(mask),data=original.slice()
    assert.equal(hasPixelAdjustments(a),false)
    processSelectivePixels(data,19,17,a);assert.deepEqual(data,original)
  }
  assert.equal(hasPixelAdjustments(withMasks(radial({exposure:.4}))),true)
  const data=original.slice();processSelectivePixels(data,19,17,withMasks(radial({exposure:.4},{invert:true})))
  assert.deepEqual(pixel(data,19,0,0),pixel(original,19,0,0))
})
test('Região acompanha rotação 90° e prévia em escala menor',()=>{
  const map=maskCoordinateMapper({width:60,height:100,sourceWidth:100,sourceHeight:60,rotation:90})
  const [x,y]=map(44.5,19.5)
  assert.ok(Math.abs(x-.2)<1e-10);assert.ok(Math.abs(y-.25)<1e-10)
  const preview=maskCoordinateMapper({width:30,height:50,sourceWidth:50,sourceHeight:30,rotation:90})
  const [px,py]=preview(22,9.5)
  assert.ok(Math.abs(x-px)<1e-10);assert.ok(Math.abs(y-py)<1e-10)
  assert.deepEqual(outputDimensions(100,60,90),{width:60,height:100})
})
test('Bandas de máscaras são idênticas ao quadro inteiro com múltiplos halos e imagem rotacionada',()=>{
  const w=29,h=37
  const base=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?(i%127===3?0:255):(i*29+Math.floor(i/27)*7)%256)
  const a={...DEFAULT_ADJUSTMENTS,noise_reduction:18,sharpness:18,masks:[radial({exposure:.25,noise_reduction:24,sharpness:18}),{...createMask('shadows','s'),edits:{noise_reduction:32,sharpness:9}},{...createMask('highlights','h'),edits:{highlights:-15}}]}
  assert.equal(processingHalo(a),6)
  for(const geometry of [{},{sourceWidth:37,sourceHeight:29,rotation:90}]){
    const whole=base.slice();processSelectivePixels(whole,w,h,a,{width:w,height:h,...geometry})
    for(const budget of [w,w*6,w*17,w*h]){
      const actual=base.slice()
      const progress=[...processCanvasBands(canvas(actual,w),w,h,a,budget,geometry)]
      assert.equal(progress.at(-1),1);assert.deepEqual(actual,whole)
    }
  }
})
test('Sugestões Gemini validam caixas, limitam edição e não inventam regiões inválidas',()=>{
  const result=parseGeminiMasks({boxes:[[200,100,700,500],[0,0,1000,1000],['20',10,700,500],[900,10,100,500]],subject_edit:{exposure:2,saturation:99,tint:-99,noise_reduction:400,rotation:90},background_edit:{exposure:-3}})
  assert.equal(result.length,2)
  assert.equal(result[0].regions.length,1)
  assert.deepEqual(result[0].regions[0],{cx:.3,cy:.45,rx:.2,ry:.25})
  assert.deepEqual(result[0].edits,{exposure:.35,tint:-6,saturation:5,noise_reduction:20})
  assert.equal(result[1].invert,true);assert.equal(result[1].edits.exposure,-.35)
  assert.deepEqual(parseGeminiMasks({boxes:[[0,0,1000,1000]],subject_edit:{exposure:1}}),[])
  assert.deepEqual(parseGeminiMasks({boxes:[[100,100,300,300]],subject_edit:{exposure:'1'}}),[])
  assert.match(buildAnalysisPrompt('stage','',undefined),/NORMALIZADAS INTEIRAS 0\.\.1000/)
})
test('Intensidade zero e fallback local não aplicam sugestões Gemini',()=>{
  const masks=parseGeminiMasks({boxes:[[100,100,500,500]],subject_edit:{exposure:.2}})
  assert.deepEqual(scaleSuggestedMasks({suggestedMasks:masks,simulated:true},100),[])
  assert.deepEqual(scaleSuggestedMasks({suggestedMasks:masks},0),[])
  assert.equal(scaleSuggestedMasks({suggestedMasks:masks},50)[0].opacity,40)
  const local=analyzeDiagnosticsLocally(measurePixels(rgba(10,10,55,65,75)),'stage')
  assert.equal(local.simulated,true);assert.equal(local.suggestedMasks,undefined)
})
test('Resposta Gemini sem sugestões continua válida; reanálise preserva máscaras existentes',async t=>{
  const originalMasks=[radial({exposure:.4})]
  t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({success:true,model:'gemini-2.5-flash',analysis:{recommended_edit:{contrast:5},selective:{boxes:[[100,100,600,600]],subject_edit:{exposure:.25}}}}),{status:200}))
  const res=await requestGeminiAnalysis('/api/reanalyze-photo',{},undefined,withMasks(...originalMasks))
  assert.deepEqual(res.recommended_edit.masks,originalMasks)
  assert.equal(res.suggestedMasks.length,1);assert.equal(res.geminiModel,'gemini-2.5-flash')
})
test('Normalização limita número, regiões, intensidade e controles e tolera histórico antigo',()=>{
  assert.deepEqual(normalizeMasks(undefined),[])
  const raw=Array.from({length:20},(_,i)=>radial({exposure:999,noise_reduction:-10,contrast:Infinity},{id:String(i),opacity:999,feather:0,regions:[{cx:3,cy:-5,rx:0,ry:2}]}))
  const masks=normalizeMasks(raw);assert.equal(masks.length,MAX_MASKS)
  assert.equal(masks[0].edits.exposure,1);assert.equal(masks[0].edits.noise_reduction,0);assert.equal(masks[0].edits.contrast,undefined)
  assert.equal(masks[0].opacity,100);assert.equal(masks[0].feather,10)
  assert.deepEqual(masks[0].regions[0],{cx:1,cy:0,rx:.02,ry:1})
})
test('Sincronização não copia posições e desfazer/refazer preserva máscaras por foto',()=>{
  const source=withMasks(radial({exposure:.4}),{...createMask('shadows','s'),edits:{shadows:12}})
  const own=radial({exposure:-.2},{id:'own'})
  const target=withMasks(own)
  assert.deepEqual(mergeAdjustmentGroups(source,target,['color']).masks,[own])
  const next=mergeAdjustmentGroups(source,target,['selective'])
  assert.deepEqual(next.masks.map(m=>m.id),['own','s'])
  const photo={id:'x',userAdjustments:target,status:'completed'}
  const change=manualChange(photo,next,undefined,10);assert.ok(change)
  const tx={changes:[change],label:'Máscara',at:10}
  const nextPhotos=applyEditTransaction([photo],tx,'redo')
  const timeline=pushEdit(emptyTimeline(),tx)
  const undone=stepTimeline(timeline,'undo')
  assert.deepEqual(applyEditTransaction(nextPhotos,undone.transaction,'undo')[0].userAdjustments,target)
  assert.deepEqual(JSON.parse(JSON.stringify(next)).masks,next.masks)
})

test('Máscaras automáticas são opcionais, exclusivas do Gemini e não substituem ajustes manuais',()=>{
  const masks=parseGeminiMasks({boxes:[[100,100,500,500]],subject_edit:{exposure:.2}})
  const analysis={suggestedMasks:masks}
  assert.deepEqual(selectMasksForAutomaticEdit(DEFAULT_ADJUSTMENTS,analysis,false),[])
  assert.deepEqual(selectMasksForAutomaticEdit(DEFAULT_ADJUSTMENTS,{...analysis,simulated:true},true),[])
  assert.deepEqual(selectMasksForAutomaticEdit(DEFAULT_ADJUSTMENTS,analysis,true),masks)
  const manual=[radial({exposure:-.4})]
  assert.deepEqual(selectMasksForAutomaticEdit(withMasks(...manual),analysis,true),manual)
})
test('Sugestões locais são tonais e não presumem assunto nem neutralizam palco saturado',()=>{
  const d=measurePixels(rgba(10,10,25,25,25))
  assert.equal(suggestTonalMasks(d,'natural')[0].kind,'shadows')
  assert.deepEqual(suggestTonalMasks({...d,chroma:.4},'stage'),[])
  assert.equal(suggestTonalMasks({...d,clippedRatio:.05},'natural').at(-1).kind,'highlights')
})
