import type { PhotoAdjustments } from '../types/photo.ts'
import { processPhotographicPixels } from './photographicEngine.ts'

type PixelContext = Pick<CanvasRenderingContext2D, 'getImageData' | 'putImageData'>

/**
 * Process bounded horizontal bands, with original (not already processed) overlap.
 * Noise reduction and sharpening each have a one-pixel spatial radius, so two
 * halo rows produce exactly the same pixels as a full-frame pass.
 */
export function* processCanvasBands(ctx: PixelContext, width: number, height: number, adjustments: PhotoAdjustments, maxPixels = 1_048_576): Generator<number> {
  const stride = width * 4
  const halo = Number(Number.isFinite(adjustments.noise_reduction) && adjustments.noise_reduction > 0) +
    Number(Number.isFinite(adjustments.sharpness) && adjustments.sharpness > 0)
  const bandRows = Math.max(1, Math.floor(maxPixels / width) - 2 * halo)
  let originalOverlap: Uint8ClampedArray | undefined
  for (let y = 0; y < height; y += bandRows) {
    const rows = Math.min(bandRows, height - y)
    const start = Math.max(0, y - halo)
    const end = Math.min(height, y + rows + halo)
    const image = ctx.getImageData(0, start, width, end - start)
    const inner = y - start
    // Prior output already overwrote the top overlap; restore source pixels.
    if (originalOverlap) image.data.set(originalOverlap, 0)
    // Save the unprocessed overlap for the next iteration, before modifying it.
    const nextStart = Math.max(0, y + rows - halo)
    originalOverlap = halo && y + rows < height
      ? image.data.slice((nextStart - start) * stride, (inner + rows) * stride)
      : undefined
    processPhotographicPixels(image.data, width, end - start, adjustments)
    ctx.putImageData(image, 0, start, 0, inner, width, rows)
    yield Math.min(1, (y + rows) / height)
  }
}
