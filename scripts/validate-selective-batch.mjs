/** Local opt-in test: no API calls, no uploads, no filenames in the output. */
import { readdir,readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import JSZip from 'jszip'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import { createMask } from '../src/services/localMasks.ts'
import { processSelectivePixels } from '../src/services/selectiveEngine.ts'
import { processCanvasBands } from '../src/services/canvasBands.ts'
import { verifyEncodedImage } from '../src/services/exportIntegrity.ts'

const dir=process.argv[2]
if(!dir)throw new Error('Uso: node scripts/validate-selective-batch.mjs DIRETORIO_PRIVADO')
const files=(await readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()&&/\.(jpe?g|png|webp)$/i.test(f.name))
if(!files.length)throw new Error('Nenhuma fotografia encontrada.')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
let same=0,changed=0,verified=0,unchanged=0,identicalOutside=0
const zip=new JSZip()
for(let i=0;i<files.length;i++){
  const path=join(dir,files[i].name),original=await readFile(path)
  const {data,info}=await sharp(original).rotate().toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,height}=info
  // A centrally placed test region is intentionally NOT person detection.
  const radial={...createMask('region','test-radial'),opacity:85,edits:{exposure:.3,noise_reduction:15,sharpness:10}}
  const a={...DEFAULT_ADJUSTMENTS,masks:[radial,{...createMask('shadows','test-shadow'),edits:{shadows:8}}]}
  const whole=new Uint8ClampedArray(data),band=whole.slice()
  const context={getImageData(x,y,w,h){return {data:band.slice(y*w*4,(y+h)*w*4),width:w,height:h}},putImageData(image,x,y,dx,dy,w,h){band.set(image.data.subarray(dy*w*4,(dy+h)*w*4),(y+dy)*w*4)}}
  for(const _ of processCanvasBands(context,width,height,a))void _
  processSelectivePixels(whole,width,height,a)
  assert.deepEqual(band,whole);same++
  assert.notEqual(hash(band),hash(data));changed++
  // Radial-only test on a preview checks exclusivity outside the ellipse on every real photo.
  const preview=await sharp(data,{raw:{width,height,channels:4}}).resize(240,240,{fit:'inside'}).raw().toBuffer({resolveWithObject:true})
  const p=new Uint8ClampedArray(preview.data),out=p.slice()
  processSelectivePixels(out,preview.info.width,preview.info.height,{...DEFAULT_ADJUSTMENTS,masks:[radial]})
  for(let y=0;y<preview.info.height;y++)for(let x=0;x<preview.info.width;x++){
    const nx=(x+.5)/preview.info.width,ny=(y+.5)/preview.info.height
    if(((nx-.5)/.3)**2+((ny-.5)/.36)**2>=1){
      const j=(y*preview.info.width+x)*4
      for(let c=0;c<4;c++)assert.equal(out[j+c],p[j+c])
    }
  }
  identicalOutside++
  const rendered=sharp(Buffer.from(band.buffer),{raw:{width,height,channels:4}})
  for(const [codec,mime] of [['jpeg','image/jpeg'],...i===0?[['png','image/png'],['webp','image/webp']]:[]]){
    const encoded=await rendered.clone().toFormat(codec,codec==='png'?{}:{quality:90}).toBuffer()
    await verifyEncodedImage(new Blob([encoded],{type:mime}),mime,{width,height})
    const decoded=await sharp(encoded).raw().toBuffer({resolveWithObject:true})
    assert.equal(decoded.info.width,width);assert.equal(decoded.info.height,height);verified++
    if(codec==='jpeg')zip.file('foto_'+String(i+1).padStart(3,'0')+'.jpg',encoded)
  }
  assert.equal(hash(await readFile(path)),hash(original));unchanged++
}
const archive=await zip.generateAsync({type:'nodebuffer',compression:'STORE'})
const checked=await JSZip.loadAsync(archive,{checkCRC32:true})
assert.equal(Object.keys(checked.files).length,files.length)
console.log(JSON.stringify({photos:files.length,bandFullFrameExact:same,photosWithSelectiveChanges:changed,outsideRadialIdenticalOnPreview:identicalOutside,formatsVerifiedAndDecoded:verified,originalFilesUnchanged:unchanged,zipFiles:Object.keys(checked.files).length,zipBytes:archive.length},null,2))
