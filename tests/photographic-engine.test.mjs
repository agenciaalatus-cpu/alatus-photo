import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_ADJUSTMENTS } from '../src/types/photo.ts'
import {
  applyPhotographicTone,
  reducePhotographicNoise,
  sharpenPhotographicDetail,
  processPhotographicPixels
} from '../src/services/photographicEngine.ts'

const settings = (changes = {}) => ({ ...DEFAULT_ADJUSTMENTS, ...changes })
const pixel = (rgb, changes) => {
  const buffer = new Uint8ClampedArray([...rgb, 255])
  applyPhotographicTone(buffer, settings(changes))
  return Array.from(buffer.slice(0, 3))
}
const gradient = () => Uint8ClampedArray.from(
  Array.from({ length: 256 }, (_, v) => [v, v, v, 255]).flat()
)
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

test('Ajustes neutros são exatamente não-destrutivos e preservam alfa', () => {
  const original = Uint8ClampedArray.from({ length: 4 * 8 * 8 }, (_, i) => (i * 61) % 256)
  const edited = original.slice()
  processPhotographicPixels(edited, 8, 8, settings())
  assert.deepEqual(edited, original)
})

test('Exposição de +1 EV dobra a luz linear, não o valor RGB codificado', () => {
  const [value] = pixel([64, 64, 64], { exposure: 1 })
  assert.ok(value >= 88 && value <= 92, `Valor sRGB esperado ~90, obtido ${value}`)
  assert.ok(pixel([128, 128, 128], { exposure: -1 })[0] < 128)
})

test('Altas luzes conservam gradações mesmo com ganho de exposição', () => {
  const values = [130, 160, 190, 220, 250].map(v => pixel([v, v, v], { exposure: 1 })[0])
  assert.ok(values.every((v, i) => i === 0 || v > values[i - 1]), values.join(', '))
  assert.ok(values.at(-1) < 255)
  assert.ok(pixel([220, 220, 220], { exposure: 1, highlights: -40 })[0] < values[3])
})

test('Temperatura fria sobe azul e temperatura quente sobe vermelho; neutro mantém cinza', () => {
  const cool = pixel([128, 128, 128], { temperature: -500 })
  const warm = pixel([128, 128, 128], { temperature: 500 })
  assert.ok(cool[2] > 128 && cool[0] < 128)
  assert.ok(warm[0] > 128 && warm[2] < 128)
  assert.deepEqual(pixel([128, 128, 128], {}), [128, 128, 128])
  const magenta = pixel([128, 128, 128], { tint: 30 })
  assert.ok(magenta[1] < magenta[0] && magenta[1] < magenta[2])
})

test('Sombras e realces atuam seletivamente, sem alterar cinza para cor', () => {
  const shadow = pixel([45, 45, 45], { shadows: 50 })
  const bright = pixel([220, 220, 220], { shadows: 50 })
  assert.ok(shadow[0] - 45 > bright[0] - 220)
  assert.equal(shadow[0], shadow[1])
  assert.equal(shadow[0], shadow[2])
  const low = pixel([45, 45, 45], { highlights: -50 })
  const high = pixel([220, 220, 220], { highlights: -50 })
  assert.ok(220 - high[0] > 45 - low[0])
})

test('Curvas tonais permanecem monotônicas e finitas nos extremos dos controles', () => {
  for (const adjustments of [
    { exposure: 2, contrast: 50, highlights: 100, shadows: 100, whites: 100, blacks: 100 },
    { exposure: -2, contrast: -50, highlights: -100, shadows: -100, whites: -100, blacks: -100 },
    { contrast: 50, highlights: -100, shadows: 100, whites: -100, blacks: 100 },
    { contrast: -50, highlights: 100, shadows: -100, whites: 100, blacks: -100 }
  ]) {
    const data = gradient()
    applyPhotographicTone(data, settings(adjustments))
    for (let i = 4; i < data.length; i += 4) {
      assert.ok(data[i] >= data[i - 4], `Gradiente invertido em ${i / 4}`)
      assert.equal(data[i], data[i + 1])
      assert.equal(data[i], data[i + 2])
    }
  }
})

test('Vibrância protege matizes quentes semelhantes à pele mais que outros matizes', () => {
  const warm = [180, 135, 90], cool = [90, 135, 180]
  const spread = rgb => Math.max(...rgb) - Math.min(...rgb)
  assert.ok(spread(pixel(warm, { vibrance: 50 })) - spread(warm) <
    spread(pixel(cool, { vibrance: 50 })) - spread(cool))
})

test('Saturação forte limita gamut sem mudar a luminância perceptual', () => {
  const color = [236, 100, 40]
  const adjusted = pixel(color, { saturation: 50, vibrance: 50 })
  assert.ok(Math.abs(luminance(adjusted) - luminance(color)) < 1)
  assert.ok(Math.max(...adjusted) - Math.min(...adjusted) > Math.max(...color) - Math.min(...color))
})

test('Redução de ruído atenua variações suaves, mas preserva bordas fortes', () => {
  const width = 9, height = 9
  const data = Uint8ClampedArray.from(
    Array.from({ length: width * height }, (_, i) => {
      const base = i % width < 4 ? 40 : 200
      const v = base + (i % 2 ? 8 : -8)
      return [v, v, v, 255]
    }).flat()
  )
  const center = (4 * width + 6) * 4
  const before = Math.abs(data[center] - 200)
  reducePhotographicNoise(data, width, height, 85)
  assert.ok(Math.abs(data[center] - 200) < before)
  const edgeA = (4 * width + 3) * 4
  const edgeB = (4 * width + 4) * 4
  assert.ok(data[edgeB] - data[edgeA] > 135)
})

test('Nitidez preserva diferenças entre canais e limita halos', () => {
  const data = new Uint8ClampedArray([
    90, 70, 50, 255, 90, 70, 50, 255, 90, 70, 50, 255,
    90, 70, 50, 255, 160, 140, 120, 255, 90, 70, 50, 255,
    90, 70, 50, 255, 90, 70, 50, 255, 90, 70, 50, 255
  ])
  sharpenPhotographicDetail(data, 3, 3, 100)
  assert.ok(data[16] > 160 && data[16] <= 172)
  assert.equal(data[16] - data[17], 20)
  assert.equal(data[17] - data[18], 20)
})

test('Transparência não contamina os vizinhos e valores inválidos são neutros', () => {
  const data = Uint8ClampedArray.from(Array.from({ length: 9 }, (_, i) => i === 4 ? [128, 128, 128, 255] : [255, 0, 0, 0]).flat())
  const before = data.slice()
  processPhotographicPixels(data, 3, 3, settings({ noise_reduction: 100, sharpness: 100, exposure: NaN, temperature: Infinity }))
  assert.deepEqual(data, before)
})
