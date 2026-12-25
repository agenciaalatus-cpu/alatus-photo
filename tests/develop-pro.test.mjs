import test from 'node:test'
import assert from 'node:assert/strict'
import {parseDevelop,mergeDevelop,samplePointCurve,normalizePointCurve,hasDevelopPixels} from '../src/services/developEffects.ts'
import {importXmpFields,exportLightroomXmp} from '../src/services/lightroomXmp.ts'
import {createColorPreset,applyColorPreset,parseNativePreset,serializeNativePreset} from '../src/services/colorPresets.ts'
import {DEFAULT_ADJUSTMENTS} from '../src/types/photo.ts'
import {normalizeAdvancedColor} from '../shared/advancedColor.js'
import {applyAdvancedColor} from '../src/services/advancedColorEngine.ts'
import {processSelectivePixels,processingHalo} from '../src/services/selectiveEngine.ts'
import {processCanvasBands} from '../src/services/canvasBands.ts'
import {hasPixelAdjustments} from '../src/services/exportIntegrity.ts'
import {sameAdjustments,manualChange,applyEditTransaction,mergeAdjustmentGroups} from '../src/services/workspaceFlow.ts'
import {createMask} from '../src/services/localMasks.ts'

const xmp=(o)=>importXmpFields(new Map(Object.entries(o)),'p','test.xmp')
const edits=(o)=>applyColorPreset(xmp(o),DEFAULT_ADJUSTMENTS)
const pix=(...pixels)=>Uint8ClampedArray.from(pixels.flat())
const patterned=(w,h)=>Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?255:(i*13+Math.floor(i/(w*4))*19)%256)
const render=(pixels,w,h,a)=>{const d=pixels.slice();processSelectivePixels(d,w,h,a);return d}
const luma=(v)=>.2126*v[0]+.7152*v[1]+.0722*v[2]

test('importa e reexporta controles Pro reais sem reinterpretar WB absoluto nem perfil',()=>{
  const p=xmp({Texture:'17',Clarity2012:'-13',Dehaze:'11',RedHue:'-40',RedSaturation:'16',BlueHue:'15',BlueSaturation:'-23',ShadowTint:'7',VignetteAmount:'-30',VignetteMidpoint:'40',PostCropVignetteAmount:'12',GrainAmount:'8',GrainSize:'29',GrainFrequency:'55',ParametricDarks:'17',ParametricMidtoneSplit:'40',ColorGradeBlending:'66',SplitToningBalance:'-12',ColorGradeGlobalHue:'200',ColorGradeGlobalSat:'7',ColorGradeGlobalLum:'-3',SharpenRadius:'1.4',SharpenDetail:'65',SharpenEdgeMasking:'60',LuminanceNoiseReductionDetail:'35',LuminanceNoiseReductionContrast:'22',ColorNoiseReduction:'20',ColorNoiseReductionDetail:'60',ColorNoiseReductionSmoothness:'45',Temperature:'5500',CameraProfile:'Test profile'})
  const d=p.develop
  assert.equal(d.texture,17);assert.equal(d.clarity,-13);assert.equal(d.dehaze,11);assert.equal(d.redHue,-40);assert.equal(d.blueSat,-23);assert.equal(d.shadowTint,7);assert.equal(d.vignette,-30);assert.equal(d.vignetteMidpoint,40);assert.equal(d.grain,8);assert.equal(d.parametricDarks,17);assert.equal(d.midtoneSplit,40);assert.equal(d.gradeBlending,66);assert.equal(d.gradeBalance,-12);assert.equal(d.globalHue,200);assert.equal(d.globalSat,7);assert.equal(d.sharpenRadius,1.4);assert.equal(d.colorNoise,20)
  assert.match(p.notes.join(' '),/Temperature/);assert.match(p.notes.join(' '),/CameraProfile/)
  const xml=exportLightroomXmp(p)
  for(const [tag,val] of [['Texture','17'],['VignetteAmount','-30'],['BlueSaturation','-23'],['SharpenRadius','1.4'],['ColorNoiseReduction','20'],['ParametricDarks','17'],['ColorGradeBlending','66']])assert.ok(xml.includes('crs:'+tag+'="'+val+'"'))
  assert.doesNotMatch(xml,/crs:(Temperature|CameraProfile)=/)
})
test('curvas com entradas arbitrárias e não monotônicas preservam todos os pontos e não extrapolam segmentos',()=>{
  const points=[[0,13],[38,96],[118,65],[201,212],[255,246]],p=xmp({ToneCurvePV2012Red:points.map(([x,y])=>x+', '+y)})
  assert.deepEqual(p.develop.pointCurves.red,points)
  for(const [x,y] of points)assert.ok(Math.abs(samplePointCurve(points,x/255)-y/255)<1e-9)
  for(let i=0;i<points.length-1;i++)for(let x=points[i][0];x<=points[i+1][0];x++){
    const v=samplePointCurve(points,x/255)*255
    assert.ok(v>=Math.min(points[i][1],points[i+1][1])-1e-8&&v<=Math.max(points[i][1],points[i+1][1])+1e-8)
  }
  assert.match(exportLightroomXmp(p),/<rdf:li>38, 96<\/rdf:li>/)
  const a=applyColorPreset(p,DEFAULT_ADJUSTMENTS);assert.equal(hasPixelAdjustments(a),true)
  const old=a.develop.pointCurves.red
  assert.equal(mergeDevelop(a.develop,{},['red'])?.pointCurves?.red,undefined)
  assert.deepEqual(a.develop.pointCurves.red,old)
})
test('desaturação Lightroom -100 resulta em cinza exato, inclusive com presença e detalhes',()=>{
  const source=patterned(47,53)
  const a=edits({Saturation:'-100',Texture:'18',Clarity2012:'13',Sharpness:'75',SharpenRadius:'1.4',SharpenEdgeMasking:'25',VignetteAmount:'-21',HueAdjustmentOrange:'25',LuminanceAdjustmentOrange:'28',ColorNoiseReduction:'25'})
  assert.equal(a.saturation,-50);assert.equal(a.develop.fullSaturation,true)
  const out=render(source,47,53,a)
  for(let i=0;i<out.length;i+=4){assert.equal(out[i],out[i+1]);assert.equal(out[i],out[i+2]);assert.equal(out[i+3],source[i+3])}
  assert.notDeepEqual(out,source)
  // Legacy adjustments without the new mode keep their original semantics.
  const legacy=render(pix([190,40,20,255]),1,1,{...DEFAULT_ADJUSTMENTS,saturation:-50})
  assert.notEqual(legacy[0],legacy[1])
})
test('misturador P&B afeta tons selecionados e não altera cinza neutro',()=>{
  const source=pix([160,70,20,255],[20,80,160,255],[100,100,100,255])
  const baseline=render(source,3,1,edits({ConvertToGrayscale:'True'}))
  const mixed=render(source,3,1,edits({ConvertToGrayscale:'True',GrayMixerOrange:'80'}))
  assert.ok(mixed[0]>baseline[0]);assert.deepEqual(mixed.slice(4),baseline.slice(4));assert.match(exportLightroomXmp(xmp({ConvertToGrayscale:'True',GrayMixerOrange:'80'})),/crs:GrayMixerOrange="80"/)
})
test('HSL não amplifica microvariações de cor em sombras quase neutras',()=>{
  const buffer=pix([12,13,14,255],[14,13,12,255],[13,12,14,255],[13,13,13,255])
  applyAdvancedColor(buffer,{hsl:{red:{luminance:80},blue:{luminance:-80},magenta:{luminance:80}},skinProtection:0})
  const y=[0,4,8,12].map(i=>luma(buffer.slice(i,i+3)))
  assert.ok(Math.max(...y)-Math.min(...y)<3)
})
test('calibração e grading global alteram cor, mas calibração primária sem shadow tint preserva cinza',()=>{
  const source=pix([170,72,40,255],[24,70,125,255],[110,110,110,255])
  const calibrated=render(source,3,1,edits({RedHue:'48',BlueSaturation:'-40'}))
  assert.notDeepEqual(calibrated.slice(0,8),source.slice(0,8));assert.deepEqual(calibrated.slice(8),source.slice(8))
  const grade=render(source,3,1,edits({ColorGradeGlobalHue:'210',ColorGradeGlobalSat:'42',ColorGradeBlending:'80'}))
  assert.notDeepEqual(grade,source)
})
test('textura, claridade, dehaze, grão, máscara de nitidez e ruído cromático têm efeito de renderização',()=>{
  const w=43,h=51,source=patterned(w,h)
  const d=[{Texture:'70'},{Clarity2012:'75'},{Dehaze:'45'},{GrainAmount:'50',GrainSize:'60'},{ParametricDarks:'80'},{VignetteAmount:'50'}]
  for(const fields of d){const a=edits(fields);assert.equal(hasPixelAdjustments(a),true);assert.notDeepEqual(render(source,w,h,a),source,JSON.stringify(fields))}
  const noisy=Uint8ClampedArray.from({length:w*h*4},(_,i)=>{const j=Math.floor(i/4),n=(j%3-1)*18;return i%4===3?255:i%4===0?120+n:i%4===1?120-Math.round(n*.3):120})
  const denoised=render(noisy,w,h,edits({ColorNoiseReduction:'90',ColorNoiseReductionSmoothness:'100'}))
  assert.notDeepEqual(denoised,noisy);const px=(20*w+20)*4
  assert.ok(Math.abs(luma(denoised.slice(px,px+3))-luma(noisy.slice(px,px+3)))<2)
  const a=edits({Sharpness:'100',SharpenRadius:'1.1',SharpenEdgeMasking:'0',SharpenDetail:'90'}),b=edits({Sharpness:'100',SharpenRadius:'2.3',SharpenEdgeMasking:'80',SharpenDetail:'25'})
  assert.notDeepEqual(render(source,w,h,a),render(source,w,h,b))
})
test('vinheta usa coordenadas da foto inteira e preserva o centro',()=>{
  const w=41,h=41,source=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?255:120)
  const dark=render(source,w,h,edits({VignetteAmount:'-80',VignetteMidpoint:'25'})),light=render(source,w,h,edits({VignetteAmount:'60',VignetteMidpoint:'25'}))
  const center=(20*w+20)*4
  assert.ok(dark[0]<120);assert.ok(light[0]>120);assert.equal(dark[center],120);assert.equal(light[center],120)
  const black=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?255:0)
  assert.deepEqual(render(black,w,h,edits({VignetteAmount:'+100'})),black)
})
test('processamento por bandas é idêntico ao quadro integral com efeitos espaciais e máscara',()=>{
  const w=55,h=69,source=patterned(w,h)
  const a={...edits({Texture:'25',Clarity2012:'-35',Sharpness:'56',SharpenRadius:'2.4',LuminanceSmoothing:'25',ColorNoiseReduction:'20',GrainAmount:'22',GrainSize:'34',VignetteAmount:'-40',Dehaze:'10'}),masks:[{...createMask('region','m'),edits:{sharpness:19,noise_reduction:10}}]}
  const band=source.slice(),full=render(source,w,h,a)
  const ctx={getImageData(x,y,w,h){return {data:band.slice(y*w*4,(y+h)*w*4),width:w,height:h}},putImageData(image,x,y,dx,dy,w,h){band.set(image.data.subarray(dy*w*4,(dy+h)*w*4),(y+dy)*w*4)}}
  assert.ok(processingHalo(a)>=13)
  for(const _ of processCanvasBands(ctx,w,h,a,280))void _
  assert.deepEqual(band,full)
})
test('presets parciais, backup, sincronização e desfazer mantêm parâmetros Pro e campos não especificados',()=>{
  const target={...DEFAULT_ADJUSTMENTS,exposure:.8,temperature:400,saturation:10,develop:{texture:13,clarity:20,fullSaturation:false,sharpenRadius:1.5,pointCurves:{red:[[0,0],[255,230]]}}}
  const p=xmp({Texture:'0',ToneCurvePV2012:['0, 0','255, 220'],Saturation:'-14'})
  const a=applyColorPreset(p,target)
  assert.equal(a.exposure,.8);assert.equal(a.temperature,400);assert.equal(a.develop.texture,0);assert.equal(a.develop.clarity,20);assert.equal(a.develop.fullSaturation,true);assert.deepEqual(a.develop.pointCurves.red,target.develop.pointCurves.red)
  assert.ok(!sameAdjustments(target,a));const photo={id:'p',userAdjustments:target},change=manualChange(photo,a)
  assert.deepEqual(applyEditTransaction(applyEditTransaction([photo],{changes:[change],label:'Preset',at:1},'redo'),{changes:[change],label:'Preset',at:1},'undo')[0].userAdjustments,target)
  const native=createColorPreset('n','Teste',a)
  assert.deepEqual(parseNativePreset(serializeNativePreset(native),'other').color.develop,native.color.develop)
  assert.deepEqual(parseNativePreset(serializeNativePreset(p),'other').develop,p.develop)
  const sync=mergeAdjustmentGroups(a,{...DEFAULT_ADJUSTMENTS,develop:{fullSaturation:false,sharpenRadius:2}},['advanced'])
  assert.equal(sync.develop.fullSaturation,false);assert.equal(sync.develop.sharpenRadius,2);assert.equal(sync.develop.clarity,20)
  assert.equal(mergeAdjustmentGroups(a,DEFAULT_ADJUSTMENTS,['color']).develop.fullSaturation,true)
  assert.equal(mergeAdjustmentGroups(a,DEFAULT_ADJUSTMENTS,['detail']).develop.sharpenRadius,1.5)
})
test('validação descarta parâmetros inseguros e conserva identidades antigas',()=>{
  assert.deepEqual(parseDevelop({texture:999,sharpenRadius:-2,clarity:'bad',foo:100,monochrome:42,pointCurves:{rgb:[[0,0],[0,2]],red:[[0,0],[255,255]]}}),{texture:100,sharpenRadius:.5,pointCurves:{red:[[0,0],[255,255]]}})
  assert.equal(normalizePointCurve([[0,0],[255,Infinity]]),undefined)
  assert.equal(hasDevelopPixels({texture:0,pointCurves:{red:[[0,0],[255,255]]},fullSaturation:true}),false)
  const buffer=patterned(12,12)
  assert.deepEqual(render(buffer,12,12,{...DEFAULT_ADJUSTMENTS,develop:{texture:0,clarity:0,monochrome:false,pointCurves:{rgb:[[0,0],[255,255]]}}}),buffer)
})
