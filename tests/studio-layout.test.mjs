import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_STUDIO_LAYOUT, STUDIO_LAYOUT_KEY, RESIZE_HANDLE_SIZE, normalizeStudioLayout, loadStudioLayout, saveStudioLayout, getPanelWidthBounds, getFilmHeightBounds, getMobilePanelBounds, clampLayoutSize, resizeFromPointer, resizeFromKey } from '../src/services/studioLayout.ts'

test('preferências do estúdio têm valores seguros e controles maiores por padrão',()=>{
  assert.equal(DEFAULT_STUDIO_LAYOUT.panelWidth,430)
  assert.equal(DEFAULT_STUDIO_LAYOUT.histogramOpen,false)
  assert.deepEqual(normalizeStudioLayout(null),DEFAULT_STUDIO_LAYOUT)
  assert.deepEqual(normalizeStudioLayout({panelWidth:9999,filmHeight:-100,mobilePanelHeight:Infinity,filmCollapsed:'yes',histogramOpen:true}),
    {...DEFAULT_STUDIO_LAYOUT,panelWidth:780,filmHeight:100,histogramOpen:true})
})
test('o limite horizontal preserva pelo menos 340 px para a foto em desktop',()=>{
  for(const width of [1024,1280,1440,1920]){
    const bounds=getPanelWidthBounds(width)
    assert.ok(width-bounds.max-RESIZE_HANDLE_SIZE>=340)
    assert.ok(bounds.min<=bounds.max)
    assert.ok(bounds.max<=780)
  }
  assert.ok(getPanelWidthBounds(280).max>=1)
})
test('arrastar a divisória para a esquerda amplia os ajustes e respeita os limites',()=>{
  const bounds=getPanelWidthBounds(1440)
  assert.equal(resizeFromPointer(430,900,750,bounds,-1),580)
  assert.equal(resizeFromPointer(430,900,1000,bounds,-1),330)
  assert.equal(resizeFromPointer(430,900,0,bounds,-1),780)
  assert.equal(resizeFromPointer(430,900,1400,bounds,-1),300)
})
test('descer a faixa de miniaturas ganha altura; painel inferior cresce para cima',()=>{
  const film=getFilmHeightBounds(650)
  assert.equal(resizeFromPointer(180,470,530,film,-1),120)
  assert.equal(resizeFromPointer(140,470,1000,film,-1),100)
  const dock=getMobilePanelBounds(600)
  assert.equal(resizeFromPointer(240,350,300,dock,-1),290)
  assert.ok(dock.max+RESIZE_HANDLE_SIZE+140<=600)
})
test('limites adaptativos evitam sobreposição em janelas menores',()=>{
  for(const h of [0,60,200,360,500,800]){
    for(const b of [getFilmHeightBounds(h),getMobilePanelBounds(h)]){
      assert.ok(b.max>=0&&b.min<=b.max)
      assert.ok(clampLayoutSize(999,b)<=b.max)
      assert.equal(clampLayoutSize(NaN,b),b.min)
    }
  }
})
test('divisórias podem ser operadas via teclado sem navegar pelas fotos',()=>{
  const b={min:300,max:780}
  assert.equal(resizeFromKey('ArrowLeft',430,b,'vertical',-1),446)
  assert.equal(resizeFromKey('ArrowRight',430,b,'vertical',-1,true),366)
  assert.equal(resizeFromKey('ArrowDown',180,{min:100,max:300},'horizontal',-1),164)
  assert.equal(resizeFromKey('Home',430,b,'vertical',-1),300)
  assert.equal(resizeFromKey('End',430,b,'vertical',-1),780)
  assert.equal(resizeFromKey('Escape',430,b,'vertical',-1),undefined)
})
test('preferências são persistidas e o tamanho escolhido não é perdido em tela menor',()=>{
  const store=new Map()
  const storage={getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)}
  const prefs={...DEFAULT_STUDIO_LAYOUT,panelWidth:740,filmHeight:178,filmCollapsed:true}
  saveStudioLayout(storage,prefs)
  assert.equal(JSON.parse(store.get(STUDIO_LAYOUT_KEY)).panelWidth,740)
  assert.deepEqual(loadStudioLayout(storage),prefs)
  assert.ok(clampLayoutSize(prefs.panelWidth,getPanelWidthBounds(1024))<740)
  assert.equal(loadStudioLayout(storage).panelWidth,740)
  store.set(STUDIO_LAYOUT_KEY,'invalid')
  assert.deepEqual(loadStudioLayout(storage),DEFAULT_STUDIO_LAYOUT)
  assert.doesNotThrow(()=>saveStudioLayout({setItem:()=>{throw Error('quota')}},prefs))
})
