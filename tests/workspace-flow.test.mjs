import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import { DEFAULT_FILTER, filterBatch, toggleSelection, resolveScope, mergeAdjustmentGroups, isReady, isPending, manualChange, pushEdit, emptyTimeline, stepTimeline, applyEditTransaction, buildHistogram } from '../src/services/workspaceFlow.ts'
const photo=(id,fields={})=>({id,filename:id+'.jpg',originalUrl:'blob:'+id,status:'waiting',fileSize:100,userAdjustments:{...DEFAULT_ADJUSTMENTS},...fields})

test('seleção explícita vazia nunca amplia processamento/exportação ao lote',()=>{
 const photos=[photo('a'),photo('b')]
 assert.deepEqual(resolveScope(photos,[]),[])
 assert.deepEqual(resolveScope(photos,['b','missing']).map(p=>p.id),['b'])
 assert.equal(resolveScope(photos).length,2)
})
test('seleção de visíveis preserva fotos ocultas e pode ser desmarcada',()=>{
 const prev=new Set(['oculta','a'])
 const next=toggleSelection(prev,['a','b'],true)
 assert.deepEqual([...next],['oculta','a','b'])
 assert.deepEqual([...toggleSelection(next,['a','b'],false)],['oculta'])
 assert.deepEqual([...prev],['oculta','a'])
})
test('filtros combinados, marca e busca sem alterar ordem original',()=>{
 const photos=[photo('IMG10',{reviewMark:'approved',status:'completed'}),photo('IMG2',{reviewMark:'approved',status:'completed'}),photo('IMG1',{reviewMark:'review'})]
 const filtered=filterBatch(photos,new Set(['IMG10','IMG2']),{...DEFAULT_FILTER,search:'img',status:'ready',review:'approved',onlySelected:true,sort:'name'})
 assert.deepEqual(filtered.map(p=>p.id),['IMG2','IMG10'])
 assert.deepEqual(photos.map(p=>p.id),['IMG10','IMG2','IMG1'])
})
test('foto manual fica exportável sem diagnóstico, ativa e original ausente não ficam',()=>{
 assert.equal(isReady(photo('a')),false)
 assert.equal(isReady(photo('b',{manualEdited:true})),true)
 assert.equal(isReady(photo('c',{manualEdited:true,status:'editing'})),false)
 assert.equal(isReady(photo('d',{status:'completed',originalUrl:''})),false)
 assert.equal(isPending(photo('a')),true)
 assert.equal(isPending(photo('e',{status:'completed'})),false)
})
test('sincronização de cor não troca iluminação, nitidez ou recorte do destino',()=>{
 const source={...DEFAULT_ADJUSTMENTS,exposure:1,temperature:350,tint:8,sharpness:70,rotation:90}
 const target={...DEFAULT_ADJUSTMENTS,exposure:-0.4,sharpness:13,crop:{x:1,y:2,width:3,height:4}}
 const next=mergeAdjustmentGroups(source,target,['color'])
 assert.equal(next.temperature,350);assert.equal(next.tint,8)
 assert.equal(next.exposure,-.4);assert.equal(next.sharpness,13);assert.equal(next.rotation,0)
 assert.deepEqual(next.crop,target.crop);assert.equal(target.temperature,0)
})
test('desfazer/refazer reverte toda a sincronização e preserva marcas e originais',()=>{
 const a=photo('a',{reviewMark:'approved'}), b=photo('b'), c=photo('c')
 const changes=[a,b].map(p=>manualChange(p,{...p.userAdjustments,exposure:.75}))
 const tx={label:'Sync',changes,at:1}
 const timeline=pushEdit(emptyTimeline(),tx)
 const edited=applyEditTransaction([a,b,c],tx,'redo')
 assert.deepEqual(edited.map(p=>p.userAdjustments.exposure),[.75,.75,0])
 const undo=stepTimeline(timeline,'undo')
 const restored=applyEditTransaction(edited,undo.transaction,'undo')
 assert.deepEqual(restored.map(p=>p.userAdjustments.exposure),[0,0,0])
 assert.equal(restored[0].manualEdited,undefined);assert.equal(restored[0].reviewMark,'approved')
 assert.equal(restored[0].originalUrl,'blob:a');assert.equal(restored[2],c)
 const redo=stepTimeline(undo.timeline,'redo');assert.deepEqual(applyEditTransaction(restored,redo.transaction,'redo').map(p=>p.userAdjustments.exposure),[.75,.75,0])
})
test('arrasto de um mesmo slider agrupa eventos e novo ajuste descarta redo',()=>{
 const p=photo('a')
 const tx1={changes:[manualChange(p,{...p.userAdjustments,exposure:.1})],at:1,label:'Ajuste',mergeKey:'exposure'}
 const after=applyEditTransaction([p],tx1,'redo')[0]
 const tx2={changes:[manualChange(after,{...after.userAdjustments,exposure:.2})],at:100,label:'Ajuste',mergeKey:'exposure'}
 const merged=pushEdit(pushEdit(emptyTimeline(),tx1),tx2)
 assert.equal(merged.undo.length,1)
 assert.equal(merged.undo[0].changes[0].before.userAdjustments.exposure,0)
 assert.equal(merged.undo[0].changes[0].after.userAdjustments.exposure,.2)
 assert.deepEqual(pushEdit(stepTimeline(merged,'undo').timeline,tx1).redo,[])
 assert.equal(manualChange(p,p.userAdjustments),null)
})
test('histograma real ignora transparência e conta clipping de luminância',()=>{
 const h=buildHistogram(Uint8ClampedArray.from([0,0,0,255,255,255,255,255,255,0,0,255,0,0,0,0]),64)
 assert.equal(h.pixels,3);assert.equal(h.shadows,1/3);assert.equal(h.highlights,1/3)
 assert.equal(h.red[63],2);assert.equal(h.blue[0],2)
 assert.equal(h.luma.reduce((a,b)=>a+b,0),3)
})
