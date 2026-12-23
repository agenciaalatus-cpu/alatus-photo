import { DEFAULT_ADJUSTMENTS, type PhotoAdjustments } from '../types/photo.ts'

import { processPhotographicPixels } from './photographicEngine.ts'

/** Shared, non-destructive rendering path for previews and full-size exports. */
export class ImageEditingService {
  /**
   * Applies all photographic adjustments non-destructively onto a target canvas.
   */
  public static renderToCanvas(
    sourceImg: HTMLImageElement | HTMLCanvasElement,
    targetCanvas: HTMLCanvasElement,
    adjustments: PhotoAdjustments = DEFAULT_ADJUSTMENTS,
    options: {
      maxDimension?: number
      drawSourceOnly?: boolean
    } = {}
  ): void {
    const ctx = targetCanvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Não foi possível inicializar o editor de imagem')

    const srcWidth = ('naturalWidth' in sourceImg ? sourceImg.naturalWidth : sourceImg.width) || 0
    const srcHeight = ('naturalHeight' in sourceImg ? sourceImg.naturalHeight : sourceImg.height) || 0

    if (!srcWidth || !srcHeight) throw new Error('Imagem ainda não carregada ou inválida')

    let targetWidth = srcWidth
    let targetHeight = srcHeight

    if (options.maxDimension && (srcWidth > options.maxDimension || srcHeight > options.maxDimension)) {
      const ratio = Math.min(options.maxDimension / srcWidth, options.maxDimension / srcHeight)
      targetWidth = Math.max(1, Math.round(srcWidth * ratio))
      targetHeight = Math.max(1, Math.round(srcHeight * ratio))
    }

    const rotation = (adjustments.rotation || 0) * (Math.PI / 180)
    const isRotated = Math.abs(adjustments.rotation || 0) > 0.01

    if (isRotated) {
      // Calculate bounding box for rotated dimensions
      const sin = Math.abs(Math.sin(rotation))
      const cos = Math.abs(Math.cos(rotation))
      targetCanvas.width = Math.round(targetWidth * cos + targetHeight * sin)
      targetCanvas.height = Math.round(targetWidth * sin + targetHeight * cos)

      ctx.imageSmoothingQuality = 'high'
      ctx.save()
      ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height)
      ctx.translate(targetCanvas.width / 2, targetCanvas.height / 2)
      ctx.rotate(rotation)
      ctx.drawImage(sourceImg, -targetWidth / 2, -targetHeight / 2, targetWidth, targetHeight)
      ctx.restore()
    } else {
      targetCanvas.width = targetWidth
      targetCanvas.height = targetHeight
      ctx.imageSmoothingQuality = 'high'
      ctx.clearRect(0, 0, targetWidth, targetHeight)
      ctx.drawImage(sourceImg, 0, 0, targetWidth, targetHeight)
    }

    const pixelControls = [
      adjustments.exposure, adjustments.contrast, adjustments.highlights, adjustments.shadows,
      adjustments.whites, adjustments.blacks, adjustments.temperature, adjustments.tint,
      adjustments.saturation, adjustments.vibrance, adjustments.sharpness, adjustments.noise_reduction
    ]
    if (options.drawSourceOnly || pixelControls.every(value => !Number.isFinite(value) || value === 0)) {
      return
    }

    const imgData = ctx.getImageData(0, 0, targetCanvas.width, targetCanvas.height)
    processPhotographicPixels(imgData.data, targetCanvas.width, targetCanvas.height, adjustments)
    ctx.putImageData(imgData, 0, 0)
  }

  /**
   * Renders image to an offscreen canvas and returns an image Blob with specified format and quality.
   */
  public static async exportProcessedImage(
    sourceImg: HTMLImageElement,
    adjustments: PhotoAdjustments,
    format: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg',
    quality: number = 0.9
  ): Promise<Blob> {
    const canvas = document.createElement('canvas')
    // Full resolution
    this.renderToCanvas(sourceImg, canvas, adjustments)

    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob && blob.type === format) resolve(blob)
          else reject(new Error('Não foi possível exportar a imagem no formato solicitado'))
        },
        format,
        quality
      )
    })
  }

  /**
   * Generates a fast preview data URL
   */
  public static generatePreviewUrl(
    sourceImg: HTMLImageElement,
    adjustments: PhotoAdjustments,
    maxDimension: number = 720
  ): string {
    const canvas = document.createElement('canvas')
    this.renderToCanvas(sourceImg, canvas, adjustments, { maxDimension })
    return canvas.toDataURL('image/jpeg', 0.85)
  }
}
