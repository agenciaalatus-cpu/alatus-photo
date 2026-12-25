/** Offline real-image verification. No upload, no output photos, no filenames in the report. */
import { readdir,readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import JSZip from 'jszip'
import { normalizeAdvancedColor } from '../shared/advancedColor.js'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import { createMask } from '../src/services/localMasks.ts'
import { processSelectivePixels } from '../src/services/selectiveEngine.ts'
import { processCanvasBands } from '../src/services/canvasBands.ts'
import { verifyEncodedImage } from '../src/services/exportIntegrity.ts'
const directory=process.argv[2]
if(!directory)throw Error('Uso: node scripts/validate-color-batch.mjs DIRETORIO_PRIVADO')
const files=(await readdir(directory,{withFileTypes:true})).filter(f=>f.isFile()&&/\.(jpe?g|png|webp)$/i.test(f.name))
if(!files.length)throw Error('Nenhuma fotografia encontrada.')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const advancedColor=normalizeAdvancedColor({
  curves:{rgb:[3,24,54,79,98],red:[0,25,52,76,100]},
  hsl:{orange:{saturation:-7},blue:{hue:6,saturation:-18,luminance:-5}},
  grading:{shadows:{hue:210,saturation:15},highlights:{hue:42,saturation:10}},skinProtection:85
})
let same=0,changed=0,verified=0,unchanged=0,previewChanged=0,alphaPreserved=0
let totalMs=0,previewMs=0
const zip=new JSZip()
for(let i=0;i<files.length;i++){
  const path=join(directory,files[i].name),original=await readFile(path)
  const {data,info}=await sharp(original).rotate().toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,height}=info
  const a={...DEFAULT_ADJUSTMENTS,advancedColor,noise_reduction:10,sharpness:8,masks:[{...createMask('shadows','shadow'),edits:{shadows:7}}]}
  const whole=new Uint8ClampedArray(data),band=whole.slice()
  const ctx={getImageData(x,y,w,h){return {data:band.slice(y*w*4,(y+h)*w*4),width:w,height:h}},putImageData(image,x,y,dx,dy,w,h){band.set(image.data.subarray(dy*w*4,(dy+h)*w*4),(y+dy)*w*4)}}
  const start=performance.now()
  for(const _ of processCanvasBands(ctx,width,height,a))void _
  totalMs+=performance.now()-start
  processSelectivePixels(whole,width,height,a)
  assert.deepEqual(band,whole);same++
  assert.notEqual(hash(band),hash(data));changed++
  for(let j=3;j<band.length;j+=4)assert.equal(band[j],data[j])
  alphaPreserved++
  const preview=await sharp(data,{raw:{width,height,channels:4}}).resize(1050,1050,{fit:'inside',withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true})
  const out=new Uint8ClampedArray(preview.data),startPreview=performance.now()
  processSelectivePixels(out,preview.info.width,preview.info.height,{...DEFAULT_ADJUSTMENTS,advancedColor})
  previewMs+=performance.now()-startPreview
  assert.notEqual(hash(out),hash(preview.data));previewChanged++
  const rendered=sharp(Buffer.from(band.buffer),{raw:{width,height,channels:4}})
  for(const [codec,mime] of [['jpeg','image/jpeg'],...i===0?[['png','image/png'],['webp','image/webp']]:[]]){
    const encoded=await rendered.clone().toFormat(codec,codec==='png'?{}:{quality:90}).toBuffer()
    await verifyEncodedImage(new Blob([encoded],{type:mime}),mime,{width,height})
    const decoded=await sharp(encoded).metadata()
    assert.equal(decoded.width,width);assert.equal(decoded.height,height);verified++
    if(codec==='jpeg')zip.file('foto_'+String(i+1).padStart(3,'0')+'.jpg',encoded)
  }
  assert.equal(hash(await readFile(path)),hash(original));unchanged++
}
const archive=await zip.generateAsync({type:'nodebuffer',compression:'STORE'})
const checked=await JSZip.loadAsync(archive,{checkCRC32:true})
assert.equal(Object.keys(checked.files).length,files.length)
console.log(JSON.stringify({photos:files.length,bandFullFrameExact:same,photosChanged:changed,previewsChanged:previewChanged,alphaPreserved,formatsVerified:verified,originalFilesUnchanged:unchanged,zipFiles:Object.keys(checked.files).length,meanFullRenderMs:Math.round(totalMs/files.length),mean1050pxPreviewMs:Math.round(previewMs/files.length)},null,2))
