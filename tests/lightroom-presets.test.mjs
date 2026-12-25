import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { CRS_NS,RDF_NS,MAX_PRESET_BYTES,readXmpFields,importXmpFields,resampleXmpCurve,exportLightroomXmp,exportLightroomZip,decodePresetBytes,importPresetDocument } from '../src/services/lightroomXmp.ts'
import { createColorPreset,applyColorPreset,normalizeColorPresets,serializeNativePreset,parseNativePreset,loadColorPresets,saveColorPresets,uniquePresetName,MAX_COLOR_PRESETS } from '../src/services/colorPresets.ts'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import { normalizeAdvancedColor } from '../shared/advancedColor.js'
import { createMask } from '../src/services/localMasks.ts'
import { manualChange,applyEditTransaction } from '../src/services/workspaceFlow.ts'

const preset=(fields,name='Imported.xmp',id='12345678-1234-4321-9876-abcdef012345')=>importXmpFields(new Map(Object.entries(fields)),id,name)
const native=(name='Aviva & <Culto>')=>createColorPreset('12345678-1234-4321-9876-abcdef012345',name,{...DEFAULT_ADJUSTMENTS,contrast:12,saturation:-7,vibrance:8,exposure:1.2,temperature:600,sharpness:24,advancedColor:normalizeAdvancedColor({curves:{rgb:[2,30,52,80,98]},hsl:{orange:{hue:-18,saturation:12}},grading:{shadows:{hue:210,saturation:17,luminance:4}},skinProtection:90})})

test('XMP mapeia luz, detalhes, HSL e grading; ignora WB e perfis explicitamente',()=>{
  const p=preset({Name:'Culto',Exposure2012:'+.75',Contrast2012:'40',Highlights2012:'-50',Shadows2012:'25',Whites2012:'-12',Blacks2012:'4',Saturation:'-20',Vibrance:'18',Sharpness:'60',LuminanceSmoothing:'33',HueAdjustmentOrange:'-30',SaturationAdjustmentBlue:'-20',LuminanceAdjustmentMagenta:'10',SplitToningShadowHue:'220',SplitToningShadowSaturation:'24',ColorGradeMidtoneHue:'40',ColorGradeMidtoneSat:'9',ColorGradeMidtoneLum:'4',ColorGradeHighlightLum:'-8',Temperature:'5500',Tint:'23',CameraProfile:'Adobe Color',CropTop:'0.1'})
  assert.equal(p.name,'Culto');assert.equal(p.source,'lightroom')
  assert.deepEqual(p.basic,{exposure:.75,contrast:20,highlights:-50,shadows:25,whites:-12,blacks:4,saturation:-10,vibrance:9,sharpness:40,noise_reduction:33})
  assert.deepEqual(p.advanced.hsl,{orange:{hue:-18},blue:{saturation:-20},magenta:{luminance:10}})
  assert.deepEqual(p.advanced.grading,{shadows:{hue:220,saturation:24},midtones:{hue:40,saturation:9,luminance:4},highlights:{luminance:-8}})
  assert.match(p.notes.join(' '),/Temperature.*CameraProfile.*CropTop/);assert.match(p.notes.join(' '),/Balanço de branco/);assert.match(p.notes.join(' '),/Perfil Adobe/)
})
test('importação parcial não reseta ajustes omitidos e pode ser desfeita',()=>{
  const p=preset({SaturationAdjustmentBlue:'0',Exposure2012:'-0.35',ColorGradeMidtoneSat:'12'})
  const a=normalizeAdvancedColor({hsl:{blue:{hue:9,saturation:35},red:{luminance:15}},curves:{red:[0,15,55,70,100]},grading:{midtones:{hue:31,luminance:12}},skinProtection:95})
  const original={...DEFAULT_ADJUSTMENTS,exposure:1.2,shadows:30,temperature:500,tint:-8,rotation:90,sharpness:21,masks:[createMask('region','m')],advancedColor:a}
  const edited=applyColorPreset(p,original)
  assert.equal(edited.exposure,-.35);assert.equal(edited.shadows,30);assert.equal(edited.temperature,500);assert.equal(edited.tint,-8);assert.equal(edited.rotation,90);assert.equal(edited.sharpness,21);assert.deepEqual(edited.masks,original.masks)
  assert.deepEqual(edited.advancedColor.hsl.blue,{hue:9,saturation:0,luminance:0});assert.deepEqual(edited.advancedColor.hsl.red,a.hsl.red)
  assert.deepEqual(edited.advancedColor.grading.midtones,{hue:31,saturation:12,luminance:12});assert.deepEqual(edited.advancedColor.curves,a.curves);assert.equal(edited.advancedColor.skinProtection,95)
  assert.equal(a.hsl.blue.saturation,35)
  const photo={id:'p',userAdjustments:original},change=manualChange(photo,edited),tx={label:'Preset',at:1,changes:[change]}
  assert.deepEqual(applyEditTransaction(applyEditTransaction([photo],tx,'redo'),tx,'undo')[0].userAdjustments,original)
})
test('normaliza limites, preserva zero e não converte strings inválidas em zero',()=>{
  const p=preset({Exposure2012:'+4',Sharpness:'200',Highlights2012:'',Shadows2012:'garbage',Saturation:'0',Contrast2012:'Infinity',HueAdjustmentRed:'-123',ColorGradeMidtoneHue:'360'})
  assert.deepEqual(p.basic,{exposure:2,saturation:0,sharpness:100})
  assert.equal(p.advanced.hsl.red.hue,-60);assert.equal(p.advanced.grading.midtones.hue,0)
  assert.match(p.notes.join(' '),/Valores limitados.*Exposure2012/);assert.match(p.notes.join(' '),/inválidos.*Contrast2012/)
  assert.equal(preset({Exposure2012:'-5'}).basic.exposure,-2)
})
test('reamostra curvas Adobe e preserva identidade',()=>{
  assert.deepEqual(resampleXmpCurve(['0, 0','255, 255']),{points:[0,25,50,75,100],approximate:false})
  assert.deepEqual(resampleXmpCurve(['0, 0','128, 160','255, 255']),{points:[0,31,63,81,100],approximate:true})
  assert.deepEqual(resampleXmpCurve(['0, 0','64, 77','128, 133','191, 204','255, 255']),{points:[0,30,52,80,100],approximate:false})
  const p=preset({ToneCurvePV2012:['0, 5','150, 155','255, 250'],ToneCurvePV2012Blue:['0, 20','100, 10','255, 255']})
  assert.ok(p.advanced.curves.rgb);assert.ok(p.advanced.curves.blue);assert.deepEqual(p.develop.pointCurves.blue,[[0,20],[100,10],[255,255]]);assert.match(p.notes.join(' '),/Curvas originais preservadas/)
  for(const v of [[],['0, 0','0, 50'],['-1, 0','255, 255'],['0, 10','255, NaN'],['0, 0','255, 250, 1'], '0, 0'])assert.equal(resampleXmpCurve(v),null)
})
test('recusa perfis e arquivos sem ajustes compatíveis; aceita P&B e curvas livres',()=>{
  for(const fields of [{PresetType:'Look',Saturation:'10'},{CameraProfile:'Adobe Color'},{Temperature:'5500'},{Saturation:'1,5'},{ToneCurvePV2012:['0, 10','0, 0']}])assert.throws(()=>preset(fields))
  assert.equal(preset({Treatment:'Black & White',Contrast2012:'10'}).develop.monochrome,true)
  assert.equal(preset({ConvertToGrayscale:'True',Saturation:'10'}).develop.monochrome,true)
  assert.deepEqual(preset({ToneCurvePV2012:['0, 10','255, 0']}).develop.pointCurves.rgb,[[0,10],[255,0]])
  assert.throws(()=>readXmpFields('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///secret">]><x/>'),/não permitidas/)
  assert.throws(()=>readXmpFields(''),/vazio/)
})
test('XML: somente namespace Camera Raw direto, nome localizado e sequência; máscara não vaza',()=>{
  const old=globalThis.DOMParser
  const xmlNS='http://www.w3.org/XML/1998/namespace'
  const attr=(namespaceURI,localName,value)=>({namespaceURI,localName,value})
  const el=(namespaceURI,localName,attributes=[],children=[],textContent='')=>({namespaceURI,localName,attributes,children,textContent,getAttributeNS(ns,k){return attributes.find(a=>a.namespaceURI===ns&&a.localName===k)?.value??null}})
  const li=(text,lang)=>el(RDF_NS,'li',lang?[attr(xmlNS,'lang',lang)]:[],[],text)
  const desc=el(RDF_NS,'Description',[attr(CRS_NS,'Exposure2012','0.5'),attr('urn:wrong','Saturation','50')],[
    el(CRS_NS,'Name',[],[el(RDF_NS,'Alt',[],[li('Localized','pt-BR'),li('Default','x-default')])]),
    el(CRS_NS,'ToneCurvePV2012',[],[el(RDF_NS,'Seq',[],[li('0, 0'),li('255, 255')])]),
    el(CRS_NS,'MaskGroupBasedCorrections',[],[el(RDF_NS,'Seq',[],[el(RDF_NS,'li',[],[el(CRS_NS,'Shadows2012',[],[],'90')])])])
  ])
  let root=el('adobe:ns:meta/','xmpmeta',[],[el(RDF_NS,'RDF',[],[desc])]),bad=false
  globalThis.DOMParser=class{parseFromString(){return {documentElement:root,getElementsByTagNameNS(){return bad?[{}]:[]}}}}
  try{
    const fields=readXmpFields('<x/>');assert.deepEqual([...fields],[['Exposure2012','0.5'],['Name','Default'],['ToneCurvePV2012',['0, 0','255, 255']],['MaskGroupBasedCorrections',null]])
    const p=importXmpFields(fields,'i','sample.xmp');assert.equal(p.name,'Default');assert.deepEqual(p.basic,{exposure:.5});assert.match(p.notes.join(' '),/MaskGroupBasedCorrections/)
    desc.children.push(el(CRS_NS,'Exposure2012',[],[],'1'));assert.throws(()=>readXmpFields('<x/>'),/duplicados/);desc.children.pop()
    root=el(RDF_NS,'RDF',[],[desc,desc]);assert.throws(()=>readXmpFields('<x/>'),/várias descrições/)
    bad=true;assert.throws(()=>readXmpFields('<x/>'),/malformado/)
  }finally{globalThis.DOMParser=old}
})
test('XMP nativo exporta nome escapado, UUID, parâmetros e curvas sem luz individual, proteção ou máscaras',()=>{
  const xml=exportLightroomXmp(native())
  assert.match(xml,/xmlns:crs="http:\/\/ns.adobe.com\/camera-raw-settings\/1.0\/"/)
  assert.match(xml,/crs:PresetType="Normal"/);assert.match(xml,/crs:UUID="12345678123443219876ABCDEF012345"/)
  assert.match(xml,/Aviva &amp; &lt;Culto&gt;/);assert.match(xml,/crs:Contrast2012="24"/);assert.match(xml,/crs:Saturation="-14"/);assert.match(xml,/crs:HueAdjustmentOrange="-30"/);assert.match(xml,/crs:SplitToningShadowHue="210"/)
  assert.match(xml,/<crs:ToneCurvePV2012><rdf:Seq>/);assert.match(xml,/<rdf:li>64, 77<\/rdf:li>/)
  assert.doesNotMatch(xml,/crs:(Exposure2012|Temperature|Sharpness|SkinProtection|MaskGroupBasedCorrections)=/)
})
test('XMP reexportado de preset parcial conserva somente campos presentes, inclusive zero',()=>{
  const xml=exportLightroomXmp(preset({SaturationAdjustmentBlue:'0',Exposure2012:'0.3',Sharpness:'45'}))
  assert.match(xml,/crs:Exposure2012="0.3"/);assert.match(xml,/crs:Sharpness="45"/);assert.match(xml,/crs:SaturationAdjustmentBlue="0"/)
  assert.doesNotMatch(xml,/crs:(Contrast2012|Shadows2012|HueAdjustmentBlue|SaturationAdjustmentOrange|ToneCurvePV2012|SplitToningShadowHue)/)
})
test('backup JSON preserva estilos nativos e importados, com ID novo',()=>{
  for(const p of [native(),preset({Exposure2012:'0.23',HueAdjustmentOrange:'-35',Tint:'20',ColorGradeShadowLum:'-10'})]){
    const backup=serializeNativePreset(p),restored=parseNativePreset(backup,'new-id')
    assert.deepEqual(restored,{...p,id:'new-id'});assert.deepEqual(importPresetDocument(backup,'test.alatus.json','new-id'),restored)
  }
  for(const raw of ['{','{}','{"format":"alatus-photo-preset","version":2,"preset":{}}','{"format":"alatus-photo-preset","version":1,"preset":{"name":"X","color":{}}}'])assert.throws(()=>parseNativePreset(raw,'id'))
})
test('biblioteca antiga migra sem alterações e suporta importação com limite, nomes únicos e validação',()=>{
  const n=native(),p=preset({Exposure2012:'0',Saturation:'-20'},'Alatus.xmp','id-2'),mem=new Map()
  const storage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)}
  saveColorPresets(storage,[n,p]);assert.deepEqual(loadColorPresets(storage),[n,p])
  assert.deepEqual(normalizeColorPresets([n,p,n,{id:'invalid',name:'None',source:'lightroom',basic:{temperature:10}}]),[n,p])
  assert.equal(uniquePresetName(n.name.toUpperCase(),[n]),n.name.toUpperCase()+' (2)')
  assert.equal(uniquePresetName('a'.repeat(60),[{...n,name:'a'.repeat(60)}]).length,60)
  assert.equal(normalizeColorPresets(Array.from({length:MAX_COLOR_PRESETS+5},(_,i)=>({...p,id:'p'+i}))).length,MAX_COLOR_PRESETS)
})
test('decodifica UTF-8 e UTF-16 com BOM; rejeita arquivos inválidos, grandes e formatos antigos',()=>{
  const raw='Olá & XMP',enc=new TextEncoder()
  assert.equal(decodePresetBytes(enc.encode(raw).buffer),raw)
  const le=new Uint8Array([255,254,...[...raw].flatMap(c=>[c.charCodeAt(0)&255,c.charCodeAt(0)>>8])])
  const be=new Uint8Array([254,255,...[...raw].flatMap(c=>[c.charCodeAt(0)>>8,c.charCodeAt(0)&255])])
  assert.equal(decodePresetBytes(le.buffer),raw);assert.equal(decodePresetBytes(be.buffer),raw)
  assert.throws(()=>decodePresetBytes(Uint8Array.of(0xff,0x9f).buffer),/Codificação/)
  assert.throws(()=>decodePresetBytes(new ArrayBuffer(MAX_PRESET_BYTES+1)),/limite/)
  assert.throws(()=>importPresetDocument('x'.repeat(MAX_PRESET_BYTES+1),'large.xmp','id'),/limite/)
  for(const ext of ['zip','lrtemplate','dng'])assert.throws(()=>importPresetDocument('','preset.'+ext,'id'),/Formato/)
})
test('ZIP de presets tem arquivos XMP seguros, sem caminhos e sem sobrescrita',async()=>{
  const zip=await exportLightroomZip([native('Aviva/Noite'),{...native('Aviva/Noite'),id:'different'},{...native('AVIVA/NOITE'),id:'different2'}])
  const parsed=await JSZip.loadAsync(await zip.arrayBuffer(),{checkCRC32:true})
  const names=Object.keys(parsed.files);assert.equal(names.length,3);assert.equal(new Set(names.map(n=>n.toLowerCase())).size,3)
  for(const name of names){assert.doesNotMatch(name,/[\\/]/);assert.match(name,/\.xmp$/);assert.match(await parsed.file(name).async('string'),/crs:PresetType="Normal"/)}
  await assert.rejects(exportLightroomZip([]),/Não há presets/)
})
