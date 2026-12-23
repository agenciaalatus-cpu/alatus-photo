import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { ExportService } from '../src/services/exportService.ts'
import { ImageEditingService } from '../src/services/imageEditingService.ts'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'

// Mock only the browser boundaries; use the production export service and actual ZIP encoder.
test('ZIP e download individual usam os mesmos ajustes, mesmo após análise-only; nomes não colidem', async t => {
  const calls = []
  const downloads = []
  const originalImage = globalThis.Image
  const originalDocument = globalThis.document
  const originalTimeout = globalThis.setTimeout
  globalThis.Image = class {
    set src(value) { this.url = value; queueMicrotask(() => this.onload()) }
  }
  globalThis.document = {
    body: { appendChild() {}, removeChild() {} },
    createElement(tag) {
      assert.equal(tag, 'a')
      return { click() { downloads.push({ url: this.href, name: this.download }) } }
    }
  }
  const timer = t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    const id = originalTimeout(fn, ms, ...args)
    if (ms > 1000) id.unref()
    return id
  })
  t.mock.method(ImageEditingService, 'exportProcessedImage', async (image, adjustments, format, quality) => {
    calls.push({ url: image.url, adjustments, format, quality })
    return new Blob([JSON.stringify(adjustments)], { type: format })
  })
  t.after(() => {
    globalThis.Image = originalImage
    globalThis.document = originalDocument
    timer.mock.restore()
    for (const file of downloads) URL.revokeObjectURL(file.url)
  })
  const adjustments = { ...DEFAULT_ADJUSTMENTS, exposure: 0.45, temperature: -100 }
  const photos = [
    { id: '1', filename: 'Foto.jpg', originalUrl: 'original-1', userAdjustments: adjustments, isOnlyAnalyzed: true },
    { id: '2', filename: 'foto.png', originalUrl: 'original-2', userAdjustments: DEFAULT_ADJUSTMENTS }
  ]
  const settings = { exportFormat: 'image/png', exportQuality: 100, exportSuffix: '_edit' }
  await ExportService.exportSinglePhoto(photos[0], settings)
  const result = await ExportService.exportBatchToZip(photos, settings)
  assert.equal(result.successCount, 2)
  assert.equal(result.failureCount, 0)
  assert.deepEqual(calls[0], calls[1], 'Exportação individual e em lote devem receber o mesmo ajuste')
  const zip = await JSZip.loadAsync(await (await fetch(downloads[1].url)).arrayBuffer())
  assert.ok(zip.file('fotos_editadas_ai/Foto_edit.png'))
  assert.ok(zip.file('fotos_editadas_ai/foto_edit_2.png'))
  assert.deepEqual(JSON.parse(await zip.file('fotos_editadas_ai/Foto_edit.png').async('string')), adjustments)
})

test('Renderização neutra usa dimensões originais; prévia reduz dimensões sem deformar', () => {
  const source = { naturalWidth: 4000, naturalHeight: 2000 }
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({
      clearRect() {}, drawImage() {},
      getImageData() { throw new Error('Ajustes neutros não devem copiar pixels') }
    })
  }
  ImageEditingService.renderToCanvas(source, canvas, DEFAULT_ADJUSTMENTS)
  assert.deepEqual([canvas.width, canvas.height], [4000, 2000])
  ImageEditingService.renderToCanvas(source, canvas, DEFAULT_ADJUSTMENTS, { maxDimension: 800 })
  assert.deepEqual([canvas.width, canvas.height], [800, 400])
})
