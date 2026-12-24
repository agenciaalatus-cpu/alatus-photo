/** Local, opt-in photographic QA. No API calls, no upload, no output files, no photo filenames in the report. */
import { readdir,readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import JSZip from 'jszip'
import { measurePixels } from '../src/services/photoDiagnostics.ts'
import { analyzeDiagnosticsLocally } from '../src/services/imageAnalysisService.ts'
import { calibrateAnalysis } from '../src/services/editorialCalibration.ts'
import { processCanvasBands } from '../src/services/canvasBands.ts'
import { processPhotographicPixels } from '../src/services/photographicEngine.ts'
import { verifyEncodedImage } from '../src/services/exportIntegrity.ts'
import { normalizeProfile } from '../shared/photoProfiles.js'

const dir=process.argv[2]
if(!dir)throw new Error('Uso: node scripts/validate-photo-batch.mjs DIRETORIO [perfil]')
const profile=normalizeProfile(process.argv[3]||'stage')
const files=(await readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()&&/\.(jpe?g|png|webp)$/i.test(f.name))
if(!files.length)throw new Error('Nenhuma imagem compatível encontrada')
const median=arr=>{const v=arr.slice().sort((a,b)=>a-b),n=v.length;return n%2?v[(n-1)/2]:(v[n/2-1]+v[n/2])/2}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const originalHashes=[]
const before=[],after=[],clipIncreases=[],dimensions={}
const zip=new JSZip()
let fullEqual=0,verified=0,brightened=0
for(let i=0;i<files.length;i++){
  const path=join(dir,files[i].name),bytes=await readFile(path)
  originalHashes.push(hash(bytes))
  const {data,info}=await sharp(bytes).rotate().toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,height}=info,rawOptions={raw:{width,height,channels:4}}
  dimensions[width+'x'+height]=(dimensions[width+'x'+height]||0)+1
  const sample=await sharp(data,rawOptions).resize(144,144,{fit:'inside',withoutEnlargement:true}).raw().toBuffer()
  const d=measurePixels(sample)
  const a=calibrateAnalysis(analyzeDiagnosticsLocally(d,profile),d,profile,85,new Uint8ClampedArray(sample)).recommended_edit
  const rgba=new Uint8ClampedArray(data),whole=rgba.slice()
  const ctx={
    getImageData(x,y,w,h){return {data:rgba.slice(y*w*4,(y+h)*w*4),width:w,height:h}},
    putImageData(image,x,y,dx,dy,w,h){rgba.set(image.data.subarray(dy*w*4,(dy+h)*w*4),(y+dy)*w*4)}
  }
  for(const _ of processCanvasBands(ctx,width,height,a))void _
  processPhotographicPixels(whole,width,height,a)
  assert.deepEqual(rgba,whole);fullEqual++
  const edited=sharp(Buffer.from(rgba.buffer),rawOptions)
  const sampled=measurePixels(await edited.clone().resize(144,144,{fit:'inside',withoutEnlargement:true}).raw().toBuffer())
  before.push(d.p50);after.push(sampled.p50)
  brightened+=Number(sampled.p50>d.p50)
  clipIncreases.push(sampled.clippedRatio-d.clippedRatio)
  for(const [codec,mime] of [['jpeg','image/jpeg'],['png','image/png'],['webp','image/webp']]){
    const encoded=await edited.clone().toFormat(codec,codec==='png'?{}:{quality:90}).toBuffer()
    await verifyEncodedImage(new Blob([encoded],{type:mime}),mime,{width,height})
    const decoded=await sharp(encoded).raw().toBuffer({resolveWithObject:true})
    assert.equal(decoded.info.width,width);assert.equal(decoded.info.height,height);verified++
    if(codec==='jpeg')zip.file('foto_'+String(i+1).padStart(3,'0')+'.jpg',encoded)
  }
  assert.equal(hash(await readFile(path)),originalHashes[i])
}
const archive=await zip.generateAsync({type:'nodebuffer',compression:'STORE'})
const check=await JSZip.loadAsync(archive,{checkCRC32:true})
assert.equal(Object.keys(check.files).length,files.length)
console.log(JSON.stringify({profile,photos:files.length,dimensions,fullFrameExact:fullEqual,formatsVerifiedAndDecoded:verified,zipFiles:Object.keys(check.files).length,zipBytes:archive.length,originalsUnchanged:files.length,medianLumaBefore:median(before),medianLumaAfter:median(after),brightened,maxNearClippingIncreasePercentagePoints:Math.round(Math.max(...clipIncreases)*10000)/100},null,2))
