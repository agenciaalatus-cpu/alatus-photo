import {parseDevelop} from './developEffects.ts'
import {applyDevelopCalibration,applyDevelopTone,applyDevelopSaturation,applyLocalPresence,applyColorNoise,applyDevelopFinish} from './developEngine.ts'
import type {MaskSpace} from './localMasks.ts'
import type { PhotoAdjustments } from '../types/photo.ts'
import { applyAdvancedColor } from './advancedColorEngine.ts'

const clamp = (value: number, min = 0, max = 1) =>
  Math.max(min, Math.min(max, value))
const safe = (value: number | undefined, min: number, max: number) =>
  clamp(typeof value === 'number' && Number.isFinite(value) ? value : 0, min, max)
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b

// sRGB is gamma encoded. Exposure and white balance must operate in linear light.
const decode = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
const encode = (v: number) => v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
const LINEAR = Float64Array.from({ length: 256 }, (_, i) => decode(i / 255))
const channelTable = (gain: number) => Float64Array.from(LINEAR, value => encode(value * gain))

/** Continuous highlight shoulder: no abrupt plateau at the channel ceiling. */
function compressHighlights(value: number, knee: number): number {
  if (value <= knee) return value
  const room = 1 - knee
  if (room <= 0) return 1
  const excess = value - knee
  return knee + room * (excess / (room + excess))
}

function createToneCurve(a: PhotoAdjustments, knee: number) {
  const shadows = safe(a.shadows, -100, 100) / 100
  const highlights = safe(a.highlights, -100, 100) / 100
  const whites = safe(a.whites, -100, 100) / 100
  const blacks = safe(a.blacks, -100, 100) / 100
  const contrast = safe(a.contrast, -50, 50) / 50

  return (input: number) => {
    let y = compressHighlights(input, knee)
    // Separate, monotonic tonal curves: preserve texture, with no per-channel clipping.
    y += shadows * 0.95 * y * (1 - y) ** 2
    y += highlights < 0 ? highlights * 0.22 * y ** 3 : highlights * 0.85 * y ** 2 * (1 - y)
    y += blacks < 0 ? blacks * 0.65 * y * (1 - y) ** 3 : blacks * 0.12 * (1 - y) ** 3
    y += whites < 0 ? whites * 0.12 * y ** 5 : whites * 0.75 * y ** 4 * (1 - y)
    y += contrast * 0.90 * y * (1 - y) * (2 * y - 1)
    return clamp(y)
  }
}

/** Reduce chroma towards the target luminance only as needed to fit sRGB. */
function gamutScale(y: number, hi: number, lo: number): number {
  return Math.min(1, hi > 0 ? (1 - y) / hi : 1, lo < 0 ? -y / lo : 1)
}

// Approximate warm skin-like hues (not face/skin segmentation).
// The weight affects vibrance only; manual saturation remains under user control.
function warmHueWeight(r: number, g: number, b: number): number {
  const spread = r - b
  if (spread <= 0 || g < b || g > r) return 0
  const hue = (g - b) / spread
  return clamp(1 - Math.abs(hue - 0.48) / 0.38) *
    clamp(spread / 0.09) * clamp((0.65 - spread) / 0.25)
}

/** Photographic color and tonal processing in place; the alpha channel is untouched. */
export function applyPhotographicTone(data: Uint8ClampedArray, a: PhotoAdjustments): void {
  const ev = safe(a.exposure, -2, 2)
  const temperature = safe(a.temperature, -1000, 1000) / 1000
  const tint = safe(a.tint, -50, 50) / 100
  const saturation = a.develop?.fullSaturation ? 0 : safe(a.saturation, -50, 50) / 100
  const vibrance = safe(a.vibrance, -50, 50) / 100
  if (!ev && !temperature && !tint && !saturation && !vibrance &&
    !safe(a.contrast, -50, 50) && !safe(a.highlights, -100, 100) &&
    !safe(a.shadows, -100, 100) && !safe(a.whites, -100, 100) && !safe(a.blacks, -100, 100)) return

  const gain = 2 ** ev
  // Reciprocal warm/cool shift: positive warms, negative increases blue.
  const rTable = channelTable(gain * Math.exp(temperature * 0.35 + tint * 0.18))
  const gTable = channelTable(gain * Math.exp(-tint * 0.36))
  const bTable = channelTable(gain * Math.exp(-temperature * 0.35 + tint * 0.18))
  const knee = 1 - Math.min(0.35, Math.max(0, ev) * 0.18 + Math.abs(temperature) * 0.10 + Math.abs(tint) * 0.08)
  const tone = createToneCurve(a, knee)
  // Lookup table for the hot loop, linearly interpolated to avoid banding.
  const scale = 2048
  const curve = Float64Array.from({ length: 4 * scale + 1 }, (_, i) => tone(i / scale))

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    const r = rTable[data[i]], g = gTable[data[i + 1]], b = bTable[data[i + 2]]
    const y = luma(r, g, b)
    const sample = clamp(y * scale, 0, curve.length - 2)
    const index = Math.floor(sample)
    const mapped = curve[index] + (curve[index + 1] - curve[index]) * (sample - index)
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const chroma = max > 0 ? clamp((max - min) / max) : 0
    const protection = warmHueWeight(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255)
    const vib = vibrance > 0 ? vibrance * (1 - chroma) * (1 - 0.72 * protection) : vibrance
    const multiplier = (1 + saturation) * (1 + vib) * (y > 0 ? mapped / y : 1)
    const dr = (r - y) * multiplier, dg = (g - y) * multiplier, db = (b - y) * multiplier
    const fit = gamutScale(mapped, Math.max(dr, dg, db), Math.min(dr, dg, db))
    data[i] = (mapped + dr * fit) * 255
    data[i + 1] = (mapped + dg * fit) * 255
    data[i + 2] = (mapped + db * fit) * 255
  }
}

/** Edge-aware denoising with stronger chroma cleanup, retaining fine luminance detail. */
export function reducePhotographicNoise(data: Uint8ClampedArray, width: number, height: number, amount: number, detail?:number, contrast?:number): void {
  const strength = safe(amount, 0, 100) / 100
  if (!strength || width < 3 || height < 3) return
  const src = new Uint8ClampedArray(data)
  const stride = width * 4
  const offsets = [-stride - 4, -stride, -stride + 4, -4, 4, stride - 4, stride, stride + 4]
  const threshold = (10 + 20 * strength)*(detail===undefined?1:1.35-detail*.007)

  for (let row = 1; row < height - 1; row++) {
    for (let col = 1; col < width - 1; col++) {
      const i = row * stride + col * 4
      if (src[i + 3] !== 255) continue
      const center = luma(src[i], src[i + 1], src[i + 2])
      let sumY = center, sumR = src[i] - center, sumB = src[i + 2] - center, weight = 1
      for (const offset of offsets) {
        const j = i + offset
        if (src[j + 3] !== 255) continue
        const y = luma(src[j], src[j + 1], src[j + 2])
        const diff = Math.abs(y - center)
        const chromaDiff = Math.max(Math.abs(src[j] - y - (src[i] - center)), Math.abs(src[j + 2] - y - (src[i + 2] - center)))
        const w = Math.max(0, 1 - diff / threshold) * Math.max(0, 1 - chromaDiff / (threshold * 1.5))
        sumY += y * w
        sumR += (src[j] - y) * w
        sumB += (src[j + 2] - y) * w
        weight += w
      }
      const y = center + (sumY / weight - center) * strength * 0.55*(contrast===undefined?1:1-contrast*.006)
      const dr = src[i] - center + (sumR / weight - (src[i] - center)) * strength * 0.8
      const db = src[i + 2] - center + (sumB / weight - (src[i + 2] - center)) * strength * 0.8
      const dg = -(0.2126 * dr + 0.0722 * db) / 0.7152
      const fit = gamutScale(y / 255, Math.max(dr, dg, db) / 255, Math.min(dr, dg, db) / 255)
      data[i] = y + dr * fit
      data[i + 1] = y + dg * fit
      data[i + 2] = y + db * fit
    }
  }
}

/** Luminance-only, thresholded sharpening: avoid colored fringes and strong halos. */
export function sharpenPhotographicDetail(data: Uint8ClampedArray, width: number, height: number, amount: number): void {
  const strength = safe(amount, 0, 100) / 100
  if (!strength || width < 3 || height < 3) return
  const src = new Uint8ClampedArray(data)
  const stride = width * 4
  const offsets = [-stride, stride, -4, 4]
  for (let row = 1; row < height - 1; row++) {
    for (let col = 1; col < width - 1; col++) {
      const i = row * stride + col * 4
      if (src[i + 3] !== 255) continue
      const center = luma(src[i], src[i + 1], src[i + 2])
      let sum = 0, count = 0
      for (const offset of offsets) {
        const j = i + offset
        if (src[j + 3] !== 255) continue
        sum += luma(src[j], src[j + 1], src[j + 2])
        count++
      }
      if (!count) continue
      const detail = center - sum / count
      // Ignore tiny variations (noise), smoothly limit large differences (halos).
      const magnitude = Math.max(0, Math.abs(detail) - 2)
      const delta = Math.sign(detail) * (12 * magnitude / (12 + magnitude)) * strength
      const bounded = clamp(delta, -Math.min(src[i], src[i + 1], src[i + 2]), 255 - Math.max(src[i], src[i + 1], src[i + 2]))
      data[i] = src[i] + bounded
      data[i + 1] = src[i + 1] + bounded
      data[i + 2] = src[i + 2] + bounded
    }
  }
}

export function processPhotographicPixels(data: Uint8ClampedArray, width: number, height: number, a: PhotoAdjustments, space:MaskSpace={width,height}): void {
  const d=parseDevelop(a.develop)
  // The same procedure is shared by live preview and full-size export.
  // Clean chromatic noise before hue mixing and monochrome conversion.
  applyColorNoise(data,width,height,d)
  applyDevelopCalibration(data,d)
  applyPhotographicTone(data,{...a,develop:d})
  applyDevelopTone(data,d)
  applyAdvancedColor(data, a.advancedColor,d)
  applyDevelopSaturation(data,d,a.saturation)
  reducePhotographicNoise(data,width,height,a.noise_reduction,d.luminanceDetail,d.luminanceContrast)
  applyLocalPresence(data,width,height,d.texture??0,2,'texture')
  applyLocalPresence(data,width,height,d.clarity??0,6,'clarity')
  if(d.sharpenRadius!==undefined||d.sharpenDetail!==undefined||d.sharpenMasking!==undefined){
    applyLocalPresence(data,width,height,a.sharpness,(d.sharpenRadius??1),'sharp',d.sharpenMasking??0,d.sharpenDetail??25)
  }else sharpenPhotographicDetail(data,width,height,a.sharpness)
  applyDevelopFinish(data,width,height,d,space)
  // Keep grayscale byte-exact even when spatial filters round near half-integers.
  if(d.monochrome||(d.fullSaturation&&a.saturation<=-50))for(let i=0;i<data.length;i+=4){
    if(data[i+3]){const y=Math.round(luma(data[i],data[i+1],data[i+2]));data[i]=data[i+1]=data[i+2]=y}
  }
}
