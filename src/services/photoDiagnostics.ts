import type { PhotoDiagnostics } from '../types/photo.ts'

/** Compact image statistics in display-referred sRGB. Not object/face detection. */
export function measurePixels(data: ArrayLike<number>): PhotoDiagnostics {
  const histogram = new Uint32Array(256)
  let count = 0, shadows = 0, highlights = 0, clipped = 0, neutral = 0, skinLike = 0
  let chroma = 0, warm = 0, green = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const lum = Math.round(.2126 * r + .7152 * g + .0722 * b)
    const max = Math.max(r,g,b), min = Math.min(r,g,b), spread = max-min
    count++
    histogram[lum]++
    shadows += Number(lum <= 35)
    highlights += Number(lum >= 220)
    clipped += Number(max >= 252)
    chroma += spread / 255
    // Restrict white-balance evidence to low-chroma, non-clipped midtones.
    if (lum >= 50 && lum <= 220 && spread <= 35) {
      neutral++
      warm += r-b
      green += g-(r+b)/2
    }
    if (r > 65 && g > 35 && b > 20 && r > g && g >= b && spread > 12 && spread < 115) skinLike++
  }
  const quantile = (q: number) => {
    const target = Math.max(1, Math.ceil(q * count))
    let total = 0
    for (let i=0; i<256; i++) {
      total += histogram[i]
      if (total >= target) return i
    }
    return 0
  }
  const n = Math.max(1,count)
  return {
    p05: quantile(.05), p50: quantile(.5), p95: quantile(.95),
    shadowRatio: shadows/n, highlightRatio: highlights/n, clippedRatio: clipped/n,
    chroma: chroma/n, neutralRatio: neutral/n,
    warmCast: neutral ? warm/neutral : 0,
    greenCast: neutral ? green/neutral : 0,
    skinLikeRatio: skinLike/n
  }
}

export function samplePhotoPixels(img: HTMLImageElement, maxDimension=144): Uint8ClampedArray {
  const canvas = document.createElement('canvas')
  const width = img.naturalWidth || img.width, height = img.naturalHeight || img.height
  const scale = Math.min(1, maxDimension / Math.max(width, height, 1))
  canvas.width = Math.max(1, Math.round(width*scale))
  canvas.height = Math.max(1, Math.round(height*scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Não foi possível medir a imagem.')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return ctx.getImageData(0,0,canvas.width,canvas.height).data
}

export function measureImage(img: HTMLImageElement): PhotoDiagnostics {
  return measurePixels(samplePhotoPixels(img))
}
