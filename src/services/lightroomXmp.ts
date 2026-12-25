import { DEVELOP_BOUNDS,normalizePointCurve,parseDevelop,samplePointCurve,type CurvePoint,type DevelopEffects,type DevelopKey } from './developEffects.ts'
import JSZip from 'jszip'
import { safeFilenamePart } from './exportIntegrity.ts'
import type { CurveChannel, HslBand, GradeZone } from '../types/photo.ts'
import { SAFE_BOUNDS } from '../types/photo.ts'
import { CURVE_CHANNELS, CURVE_INPUTS, HSL_BANDS, GRADE_ZONES, normalizeAdvancedColor, parseAdvancedPatch } from '../../shared/advancedColor.js'
import { createLightroomPreset,isLightroomPreset,parseNativePreset,normalizePresetGlobal,type ColorPreset,type LightroomColorPreset,type PresetGlobal,type PresetGlobalKey,type AdvancedPresetPatch } from './colorPresets.ts'

export const CRS_NS='http://ns.adobe.com/camera-raw-settings/1.0/'
export const RDF_NS='http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const XMP_NS='adobe:ns:meta/'
const XML_NS='http://www.w3.org/XML/1998/namespace'
export const MAX_PRESET_BYTES=1024*1024
type XmpField=string|string[]|null
export type XmpFields=ReadonlyMap<string,XmpField>
const cap=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
const scalar=(fields:XmpFields,tag:string)=>typeof fields.get(tag)==='string'?String(fields.get(tag)).trim():undefined
const numeric=(raw:unknown)=>typeof raw==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim())&&Number.isFinite(Number(raw))?Number(raw):undefined

// Lightroom/ACR uses legacy split-toning tags for shadows and highlights,
// and ColorGrade* tags for midtones and the three luminance controls.
const gradeTags:Record<GradeZone,Record<'hue'|'saturation'|'luminance',readonly string[]>>={
  shadows:{hue:['SplitToningShadowHue','ColorGradeShadowHue'],saturation:['SplitToningShadowSaturation','ColorGradeShadowSat'],luminance:['ColorGradeShadowLum']},
  midtones:{hue:['ColorGradeMidtoneHue'],saturation:['ColorGradeMidtoneSat'],luminance:['ColorGradeMidtoneLum']},
  highlights:{hue:['SplitToningHighlightHue','ColorGradeHighlightHue'],saturation:['SplitToningHighlightSaturation','ColorGradeHighlightSat'],luminance:['ColorGradeHighlightLum']}
}
const curveTags:Record<CurveChannel,string>={rgb:'ToneCurvePV2012',red:'ToneCurvePV2012Red',green:'ToneCurvePV2012Green',blue:'ToneCurvePV2012Blue'}
const bandSuffix:Record<HslBand,string>={red:'Red',orange:'Orange',yellow:'Yellow',green:'Green',aqua:'Aqua',blue:'Blue',purple:'Purple',magenta:'Magenta'}
const hslPrefix={hue:'HueAdjustment',saturation:'SaturationAdjustment',luminance:'LuminanceAdjustment'} as const
const basicTags:readonly {tag:string;key:PresetGlobalKey;scale:number;min:number;max:number}[]=[
  {tag:'Exposure2012',key:'exposure',scale:1,min:-5,max:5},
  {tag:'Contrast2012',key:'contrast',scale:.5,min:-100,max:100},
  {tag:'Highlights2012',key:'highlights',scale:1,min:-100,max:100},
  {tag:'Shadows2012',key:'shadows',scale:1,min:-100,max:100},
  {tag:'Whites2012',key:'whites',scale:1,min:-100,max:100},
  {tag:'Blacks2012',key:'blacks',scale:1,min:-100,max:100},
  {tag:'Saturation',key:'saturation',scale:.5,min:-100,max:100},
  {tag:'Vibrance',key:'vibrance',scale:.5,min:-100,max:100},
  {tag:'Sharpness',key:'sharpness',scale:2/3,min:0,max:150},
  {tag:'LuminanceSmoothing',key:'noise_reduction',scale:1,min:0,max:100},
]
// Additional develop controls use native Adobe ranges; their rendering is an independent approximation.
const developTags:Record<DevelopKey,string>={
  texture:'Texture',clarity:'Clarity2012',dehaze:'Dehaze',
  vignette:'VignetteAmount',vignetteMidpoint:'VignetteMidpoint',postVignette:'PostCropVignetteAmount',postMidpoint:'PostCropVignetteMidpoint',postFeather:'PostCropVignetteFeather',
  grain:'GrainAmount',grainSize:'GrainSize',grainRoughness:'GrainFrequency',
  redHue:'RedHue',redSat:'RedSaturation',greenHue:'GreenHue',greenSat:'GreenSaturation',blueHue:'BlueHue',blueSat:'BlueSaturation',shadowTint:'ShadowTint',
  parametricShadows:'ParametricShadows',parametricDarks:'ParametricDarks',parametricLights:'ParametricLights',parametricHighlights:'ParametricHighlights',
  shadowSplit:'ParametricShadowSplit',midtoneSplit:'ParametricMidtoneSplit',highlightSplit:'ParametricHighlightSplit',
  gradeBalance:'SplitToningBalance',gradeBlending:'ColorGradeBlending',globalHue:'ColorGradeGlobalHue',globalSat:'ColorGradeGlobalSat',globalLum:'ColorGradeGlobalLum',
  sharpenRadius:'SharpenRadius',sharpenDetail:'SharpenDetail',sharpenMasking:'SharpenEdgeMasking',
  luminanceDetail:'LuminanceNoiseReductionDetail',luminanceContrast:'LuminanceNoiseReductionContrast',colorNoise:'ColorNoiseReduction',colorNoiseDetail:'ColorNoiseReductionDetail',colorNoiseSmoothness:'ColorNoiseReductionSmoothness'
}
function rawXmpCurve(raw:unknown):CurvePoint[]|undefined{
  if(!Array.isArray(raw)||raw.length<2||raw.length>128)return
  const pairs=raw.map(v=>typeof v==='string'?v.split(',').map(numeric):undefined)
  return normalizePointCurve(pairs)
}
const metadata=new Set(['Name','ShortName','SortName','Group','Description','PresetType','Cluster','UUID','Version','ProcessVersion','HasSettings','HasCrop','AlreadyApplied','Copyright','ContactInfo','CameraModelRestriction','RequiresRenditionBehavior','Digest','PresetDigest','RawFileName','HasMasking','Treatment'])
const advancedFields=['hue','saturation','luminance'] as const

/** Browser-standard XML parsing: no network, DTD, entity declarations or nested mask values. */
export function readXmpFields(xml:string):Map<string,XmpField>{
  if(!xml.trim()||xml.length>MAX_PRESET_BYTES||/<\s*!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml))throw Error('XMP vazio, muito grande ou contém declarações XML não permitidas.')
  if(typeof DOMParser==='undefined')throw Error('Leitor XML não disponível neste ambiente.')
  const document=new DOMParser().parseFromString(xml,'application/xml')
  if(document.getElementsByTagNameNS('*','parsererror').length)throw Error('Arquivo XMP malformado.')
  const root=document.documentElement
  const rdf=root.namespaceURI===RDF_NS&&root.localName==='RDF'?root:
    root.namespaceURI===XMP_NS&&root.localName==='xmpmeta'?Array.from(root.children).find(e=>e.namespaceURI===RDF_NS&&e.localName==='RDF'):undefined
  if(!rdf)throw Error('Não foi encontrada uma estrutura XMP/RDF válida.')
  const descriptions=Array.from(rdf.children).filter(e=>e.namespaceURI===RDF_NS&&e.localName==='Description')
  const candidates:Map<string,XmpField>[]=[]
  for(const description of descriptions){
    const map=new Map<string,XmpField>()
    const set=(tag:string,value:XmpField)=>{
      if(map.has(tag))throw Error('XMP com campos de revelação duplicados.')
      map.set(tag,value)
    }
    for(const attr of Array.from(description.attributes))if(attr.namespaceURI===CRS_NS)set(attr.localName,attr.value)
    // Only direct children of this RDF Description. Nested camera profiles
    // and masks may be complex; never read their sliders as global edits.
    for(const child of Array.from(description.children)){
      if(child.namespaceURI!==CRS_NS)continue
      if(!child.children.length){set(child.localName,child.textContent??'');continue}
      const list=child.children.length===1?child.children[0]:undefined
      if(list?.namespaceURI===RDF_NS&&['Seq','Alt'].includes(list.localName)){
        const items=Array.from(list.children)
        if(!items.every(item=>item.namespaceURI===RDF_NS&&item.localName==='li'&&!item.children.length)){set(child.localName,null);continue}
        if(list.localName==='Alt'){
          const preferred=items.find(item=>item.getAttributeNS(XML_NS,'lang')==='x-default')??items[0]
          set(child.localName,preferred?.textContent??'')
        }else set(child.localName,items.map(item=>item.textContent??''))
      }else set(child.localName,null)
    }
    if(map.size)candidates.push(map)
  }
  if(candidates.length!==1)throw Error(candidates.length?'Arquivo com várias descrições de revelação; importe um preset por XMP.':'Não há ajustes Camera Raw/Lightroom neste XMP.')
  return candidates[0]
}

/** XMP 0..255 arbitrary points -> five immutable input positions. Nonmonotone curves are unsupported. */
export function resampleXmpCurve(raw:unknown):{points:number[];approximate:boolean}|null{
  if(!Array.isArray(raw)||raw.length<2||raw.length>128)return null
  const points:[number,number][]=[]
  for(const s of raw){
    if(typeof s!=='string')return null
    const pair=s.split(',')
    if(pair.length!==2)return null
    const x=numeric(pair[0]),y=numeric(pair[1])
    if(x===undefined||y===undefined||x<0||x>255||y<0||y>255)return null
    if(points.length&&(x<=points.at(-1)![0]||y<points.at(-1)![1]))return null
    points.push([x,y])
  }
  const anchors=CURVE_INPUTS.map(x=>Math.round(x*255/100))
  const values=anchors.map(x=>{
    if(x<=points[0][0])return Math.round(points[0][1]*100/255)
    if(x>=points.at(-1)![0])return Math.round(points.at(-1)![1]*100/255)
    const i=points.findIndex(p=>p[0]>=x),a=points[i-1],b=points[i]
    return Math.round((a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]))*100/255)
  })
  const identity=points[0][0]===0&&points.at(-1)![0]===255&&points.every(([x,y])=>x===y)
  return {points:values,approximate:!identity&&(points.length!==5||points.some(([x],i)=>x!==anchors[i]))}
}
export function importXmpFields(fields:XmpFields,id:string,fallbackName:string):LightroomColorPreset{
  const type=scalar(fields,'PresetType')
  if(type&&type.toLowerCase()!=='normal')throw Error('Este XMP é um perfil ou outro tipo de preset, não um preset de revelação normal.')
  const monochromeTag=scalar(fields,'ConvertToGrayscale')
  const treatment=scalar(fields,'Treatment')
  const isMono=/^(true|1)$/i.test(monochromeTag??'')||/black|mono|grayscale|preto/i.test(treatment??'')
  const name=scalar(fields,'Name')||fallbackName.replace(/\.xmp$/i,'')||'Preset Lightroom'
  const basic:PresetGlobal={},advanced:Required<Pick<AdvancedPresetPatch,'curves'|'hsl'|'grading'>>={curves:{},hsl:{},grading:{}},notes:string[]=[]
  const develop:DevelopEffects={}
  const handled=new Set<string>(),clipped:string[]=[],invalid:string[]=[],approximated:string[]=[]
  const read=(tag:string,min:number,max:number,scale=1)=>{
    if(!fields.has(tag))return undefined
    handled.add(tag)
    const n=numeric(scalar(fields,tag))
    if(n===undefined){invalid.push(tag);return undefined}
    if(n<min||n>max)clipped.push(tag)
    return cap(n,min,max)*scale
  }
  for(const entry of basicTags){
    const v=read(entry.tag,entry.min,entry.max,entry.scale)
    if(v===undefined)continue
    const b=SAFE_BOUNDS[entry.key]
    if(v<b.min||v>b.max)clipped.push(entry.tag)
    basic[entry.key]=cap(v,b.min,b.max)
    if(entry.key==='saturation')develop.fullSaturation=true
  }
  for(const [key,tag] of Object.entries(developTags) as [DevelopKey,string][]){
    const [min,max]=DEVELOP_BOUNDS[key]
    const v=read(tag,min,key==='globalHue'?360:max)
    if(v!==undefined)develop[key]=key==='globalHue'&&v===360?0:v
  }
  if(monochromeTag!==undefined){
    handled.add('ConvertToGrayscale')
    if(!/^(true|false|0|1)$/i.test(monochromeTag))invalid.push('ConvertToGrayscale')
    else develop.monochrome=isMono
  }else if(isMono||/^(color|colour)$/i.test(treatment??''))develop.monochrome=isMono
  for(const band of HSL_BANDS){
    const v=read('GrayMixer'+bandSuffix[band],-100,100)
    if(v!==undefined)(develop.bwMix??={})[band]=v
  }
  for(const channel of CURVE_CHANNELS){
    const tag=curveTags[channel]
    if(!fields.has(tag))continue
    handled.add(tag)
    const raw=rawXmpCurve(fields.get(tag))
    if(!raw){invalid.push(tag);continue}
    ;(develop.pointCurves??={})[channel]=raw
    const legacy=resampleXmpCurve(fields.get(tag))
    const preview=legacy?.points??CURVE_INPUTS.map(x=>Math.round(samplePointCurve(raw,x/100)*100))
    // Five editable anchors are only a preview; render and XMP export preserve all source points.
    for(let i=1;i<preview.length;i++)preview[i]=Math.max(preview[i-1],preview[i])
    advanced.curves[channel]=preview
    if(!legacy||legacy.approximate)approximated.push(tag)
  }
  if(Object.keys(advanced.curves).length)handled.add('ToneCurveName2012')
  for(const band of HSL_BANDS)for(const field of advancedFields){
    const tag=hslPrefix[field]+bandSuffix[band]
    const v=read(tag,-100,100,field==='hue'?.6:1)
    if(v!==undefined)(advanced.hsl[band]??={})[field]=v
  }
  for(const zone of GRADE_ZONES)for(const field of advancedFields){
    const tags=gradeTags[zone][field]
    const supported=tags.filter(tag=>fields.has(tag))
    if(supported.length>1)notes.push('Tags duplicadas de color grading; foi priorizada a tag '+supported[0]+'.')
    let value:number|undefined
    for(const tag of supported){
      const v=read(tag,field==='luminance'?-100:0,field==='hue'?360:100)
      if(value===undefined&&v!==undefined)value=field==='hue'&&v===360?0:v
    }
    if(value!==undefined)(advanced.grading[zone]??={})[field]=value
  }
  const unknown=[...fields.keys()].filter(k=>!handled.has(k)&&!metadata.has(k)&&!k.startsWith('Supports'))
  if(approximated.length)notes.push('Curvas originais preservadas; apenas os 5 controles manuais são aproximados: '+approximated.join(', ')+'.')
  if(clipped.length)notes.push('Valores limitados à faixa do Alatus: '+[...new Set(clipped)].join(', ')+'.')
  if(invalid.length)notes.push('Ajustes inválidos ou curvas malformadas ignorados: '+invalid.join(', ')+'.')
  if(unknown.length){
    // Report every unsupported field in bounded, readable groups. Do not hide active fields behind neutral defaults.
    const active=unknown.filter(k=>{const v=scalar(fields,k);return v===undefined||!['','0','0.0','0.00','false'].includes(v.toLowerCase())})
    notes.push(handled.size+' campos reconhecidos; '+unknown.length+' sem equivalente ('+active.length+' não nulos).')
    const order=[...active,...unknown.filter(k=>!active.includes(k))]
    for(let i=0;i<Math.min(order.length,60);i+=8)notes.push('Sem equivalente (ignorados): '+order.slice(i,i+8).join(', ')+'.')
  }else notes.push(handled.size+' campos reconhecidos.')

  if(fields.has('WhiteBalance')||fields.has('Temperature')||fields.has('Tint')||fields.has('IncrementalTemperature')||fields.has('IncrementalTint'))notes.push('Balanço de branco do Lightroom não é equivalente ao ajuste relativo do Alatus; preservado na foto.')
  if(fields.has('Look')||fields.has('CameraProfile'))notes.push('Perfil Adobe/Look não transferido; o resultado pode diferir do Lightroom.')
  if(Object.keys(advanced.hsl).length||Object.keys(advanced.grading).length||Object.keys(advanced.curves).length)notes.push('Use o modo Fiel para não atenuar os ajustes de cor; o modo Proteção de pele preserva a proteção da foto.')
  const preset=createLightroomPreset(id,name,basic,advanced,notes,develop)
  if(!Object.keys(preset.basic).length&&!Object.keys(preset.advanced).length&&!Object.keys(preset.develop??{}).length)throw Error('Nenhum ajuste de revelação compatível encontrado neste XMP.')
  return preset
}

export function importLightroomXmp(xml:string,id:string,fallbackName:string):LightroomColorPreset{
  return importXmpFields(readXmpFields(xml),id,fallbackName)
}
function escapeXml(text:string){
  // Remove illegal XML 1.0 control characters; all content is text, never markup.
  return Array.from(text).filter(c=>{
    const n=c.codePointAt(0)!
    return n===9||n===10||n===13||(n>=32&&n<=0xd7ff)||(n>=0xe000&&n<=0xfffd)||(n>=0x10000&&n<=0x10ffff)
  }).join('').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')
}
const numberText=(v:number)=>String(Math.round(v*100)/100)
export function exportLightroomXmp(preset:ColorPreset):string{
  const partial=isLightroomPreset(preset)
  const basic=partial?normalizePresetGlobal(preset.basic):normalizePresetGlobal(preset.color)
  const advanced:AdvancedPresetPatch=partial?parseAdvancedPatch(preset.advanced) as AdvancedPresetPatch:normalizeAdvancedColor(preset.color.advancedColor)
  const develop=parseDevelop(partial?preset.develop:preset.color.develop)
  const uuid=/^[0-9a-f]{32}$/i.test(preset.id.replace(/-/g,''))?preset.id.replace(/-/g,'').toUpperCase():crypto.randomUUID().replace(/-/g,'').toUpperCase()
  const attrs:Record<string,string>={PresetType:'Normal',Cluster:'',UUID:uuid,SupportsAmount:'False',SupportsColor:'True',SupportsMonochrome:'True',SupportsHighDynamicRange:'False',SupportsNormalDynamicRange:'True',SupportsSceneReferred:'True',SupportsOutputReferred:'True',Version:'13.0',ProcessVersion:'11.0',HasSettings:'True'}
  for(const e of basicTags){
    if(basic[e.key]!==undefined){const value=cap(basic[e.key]!/e.scale,e.min,e.max);attrs[e.tag]=e.key==='exposure'?numberText(value):String(Math.round(value))}
  }
  for(const [key,tag] of Object.entries(developTags) as [DevelopKey,string][])if(develop[key]!==undefined)attrs[tag]=numberText(develop[key]!)
  if(develop.monochrome!==undefined)attrs.ConvertToGrayscale=develop.monochrome?'True':'False'
  for(const band of HSL_BANDS)if(develop.bwMix?.[band]!==undefined)attrs['GrayMixer'+bandSuffix[band]]=numberText(develop.bwMix[band]!)
  for(const band of HSL_BANDS)for(const field of advancedFields){
    const v=advanced.hsl?.[band]?.[field]
    if(typeof v==='number')attrs[hslPrefix[field]+bandSuffix[band]]=numberText(field==='hue'?Math.round(v/.6):v)
  }
  for(const zone of GRADE_ZONES)for(const field of advancedFields){
    const v=advanced.grading?.[zone]?.[field]
    if(typeof v==='number')attrs[gradeTags[zone][field][0]]=numberText(v)
  }
  const curves=CURVE_CHANNELS.filter(k=>develop.pointCurves?.[k]||advanced.curves?.[k])
  if(curves.length)attrs.ToneCurveName2012='Custom'
  const curveXml=curves.map(k=>{
    const points=develop.pointCurves?.[k]??advanced.curves![k]!.map((v:number,i:number)=>[Math.round(CURVE_INPUTS[i]*255/100),Math.round(v*255/100)])
    return '    <crs:'+curveTags[k]+'><rdf:Seq>\n'+points.map(([x,y])=>'      <rdf:li>'+numberText(x)+', '+numberText(y)+'</rdf:li>').join('\n')+'\n    </rdf:Seq></crs:'+curveTags[k]+'>'
  }).join('\n')
  return '<?xml version="1.0" encoding="UTF-8"?>\n<x:xmpmeta xmlns:x="'+XMP_NS+'">\n  <rdf:RDF xmlns:rdf="'+RDF_NS+'">\n  <rdf:Description rdf:about="" xmlns:crs="'+CRS_NS+'"\n    '+Object.entries(attrs).map(([k,v])=>'crs:'+k+'="'+escapeXml(v)+'"').join('\n    ')+'>\n    <crs:Name><rdf:Alt><rdf:li xml:lang="x-default">'+escapeXml(preset.name)+'</rdf:li></rdf:Alt></crs:Name>\n    <crs:Group><rdf:Alt><rdf:li xml:lang="x-default">Alatus Photo</rdf:li></rdf:Alt></crs:Group>\n    <crs:Description><rdf:Alt><rdf:li xml:lang="x-default">Preset Alatus Photo - conversão aproximada</rdf:li></rdf:Alt></crs:Description>\n'+curveXml+'\n  </rdf:Description>\n  </rdf:RDF>\n</x:xmpmeta>\n'
}
export function decodePresetBytes(bytes:ArrayBuffer){
  if(bytes.byteLength>MAX_PRESET_BYTES)throw Error('Arquivo excede o limite de 1 MB por preset.')
  const view=new Uint8Array(bytes)
  const encoding=view[0]===0xff&&view[1]===0xfe?'utf-16le':view[0]===0xfe&&view[1]===0xff?'utf-16be':'utf-8'
  try{return new TextDecoder(encoding,{fatal:true}).decode(bytes)}catch{throw Error('Codificação de texto inválida. Exporte novamente em XMP UTF-8.')}
}
export function importPresetDocument(text:string,filename:string,id:string):ColorPreset{
  if(text.length>MAX_PRESET_BYTES)throw Error('Arquivo excede o limite de 1 MB por preset.')
  if(/\.xmp$/i.test(filename))return importLightroomXmp(text,id,filename)
  if(/\.json$/i.test(filename))return parseNativePreset(text,id)
  throw Error('Formato não suportado. Selecione XMP ou JSON do Alatus (extraia ZIP antes).')
}

/** Lightroom Classic can import a ZIP of XMP files. Safe, flat, unique names. */
export async function exportLightroomZip(presets:readonly ColorPreset[]):Promise<Blob>{
  if(!presets.length)throw Error('Não há presets para exportar.')
  const archive=new JSZip(),used=new Set<string>()
  for(const preset of presets){
    const base=safeFilenamePart(preset.name).slice(0,80)||'Alatus - Preset'
    let name=base+'.xmp',suffix=2
    while(used.has(name.toLocaleLowerCase('pt-BR')))name=base+' ('+(suffix++)+').xmp'
    used.add(name.toLocaleLowerCase('pt-BR'))
    archive.file(name,exportLightroomXmp(preset))
  }
  return archive.generateAsync({type:'blob',compression:'DEFLATE'})
}
