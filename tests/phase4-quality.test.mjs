import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { processCanvasBands } from '../src/services/canvasBands.ts'
import { processPhotographicPixels,applyPhotographicTone } from '../src/services/photographicEngine.ts'
import { verifyEncodedImage,outputDimensions } from '../src/services/exportIntegrity.ts'
import { ExportService } from '../src/services/exportService.ts'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import { measurePixels } from '../src/services/photoDiagnostics.ts'
import { calibrateAnalysis,isDiffuseLowLight } from '../src/services/editorialCalibration.ts'
import { analyzeDiagnosticsLocally } from '../src/services/imageAnalysisService.ts'

export function memoryCanvas(data,width){
  return {
    getImageData(x,y,w,h){assert.equal(x,0);assert.equal(w,width);return {data:data.slice(y*w*4,(y+h)*w*4),width:w,height:h}},
    putImageData(image,x,y,dx,dy,w,h){assert.equal(dx,0);assert.equal(x,0);assert.equal(w,width);data.set(image.data.subarray(dy*w*4,(dy+h)*w*4),(y+dy)*w*4)}
  }
}
test('Bandas com halos preservam exatamente o processamento de quadro inteiro, inclusive transparência',()=>{
  const width=23,height=41
  const raw=Uint8ClampedArray.from({length:width*height*4},(_,i)=>i%4===3?(i%91===3?0:255):(i*73+Math.floor(i/31)*11)%256)
  for(const adjustments of [
    {...DEFAULT_ADJUSTMENTS, exposure:.6, temperature:125, noise_reduction:28, sharpness:37},
    {...DEFAULT_ADJUSTMENTS, contrast:15,sharpness:55},
    {...DEFAULT_ADJUSTMENTS,noise_reduction:40},
    {...DEFAULT_ADJUSTMENTS, exposure:-.2}
  ]){
    const expected=raw.slice();processPhotographicPixels(expected,width,height,adjustments)
    for(const limit of [width,width*5,width*9,width*height]){
      const actual=raw.slice()
      const progress=[...processCanvasBands(memoryCanvas(actual,width),width,height,adjustments,limit)]
      assert.equal(progress.at(-1),1);assert.deepEqual(actual,expected)
    }
  }
})
test('JPEG, PNG e WebP reais têm formato e dimensões validados; cabeçalho incorreto é recusado',async()=>{
  const src=sharp({create:{width:71,height:43,channels:3,background:'#a5b6c7'}})
  for(const [codec,mime] of [['jpeg','image/jpeg'],['png','image/png'],['webp','image/webp']]){
    const bytes=await src.clone().toFormat(codec).toBuffer()
    const blob=new Blob([bytes],{type:mime})
    assert.deepEqual(await verifyEncodedImage(blob,mime,{width:71,height:43}),{width:71,height:43,format:mime,bytes:bytes.length})
    await assert.rejects(verifyEncodedImage(blob,mime,{width:72,height:43}),/Dimensões/)
  }
  await assert.rejects(verifyEncodedImage(new Blob(['not a jpeg'],{type:'image/jpeg'}),'image/jpeg',{width:71,height:43}),/cabeçalho/)
  assert.deepEqual(outputDimensions(4000,2000,0),{width:4000,height:2000})
  assert.deepEqual(outputDimensions(4000,2000,90),{width:2000,height:4000})
  const smallRotation=outputDimensions(4000,2000,.4)
  assert.ok(smallRotation.width>4000&&smallRotation.height>2000)
})
test('Nomes de exportação não criam caminhos nem nomes reservados',()=>{
  assert.equal(ExportService.getExportFilename('../CON.jpg','','image/jpeg'),'_CON.jpg')
  const name=ExportService.getExportFilename('a/b.jpg','/../../foo','image/png')
  assert.ok(!/[\\/]/.test(name));assert.ok(name.endsWith('.png'))
})
test('Cultos e palco distinguem ambiente pouco iluminado de luz saturada',()=>{
  const rgba=Uint8ClampedArray.from(Array.from({length:100},(_,i)=>i<30?[18,20,24,255]:i<80?[72,78,82,255]:[140,148,151,255]).flat())
  const d=measurePixels(rgba)
  assert.equal(isDiffuseLowLight(d,'stage'),true)
  const result=calibrateAnalysis(analyzeDiagnosticsLocally(d,'stage'),d,'stage',85,rgba)
  assert.ok(result.recommended_edit.exposure>0)
  const led=measurePixels(Uint8ClampedArray.from(Array.from({length:100},()=>[20,10,240,255]).flat()))
  assert.equal(isDiffuseLowLight(led,'stage'),false)
})
test('Proteção de realces compara o resultado tonal e reduz exposição automática quando necessário',()=>{
  const rgba=Uint8ClampedArray.from(Array.from({length:100},(_,i)=>i<70?[60,70,80,255]:[225,190,155,255]).flat())
  const d=measurePixels(rgba),raw=analyzeDiagnosticsLocally(d,'natural')
  raw.recommended_edit={...DEFAULT_ADJUSTMENTS,exposure:1.35,whites:30,saturation:12}
  const result=calibrateAnalysis(raw,d,'natural',100,rgba)
  assert.ok(result.recommended_edit.exposure<1.35)
  const edited=rgba.slice();applyPhotographicTone(edited,result.recommended_edit)
  assert.ok(measurePixels(edited).clippedRatio<=Math.max(.025,d.clippedRatio+.02))
})
