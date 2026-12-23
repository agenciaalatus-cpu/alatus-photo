import JSZip from 'jszip'
import type { PhotoItem, AppSettings } from '../types/photo.ts'
import { ImageEditingService } from './imageEditingService.ts'

export interface ExportProgress {
  current: number
  total: number
  currentFilename: string
  percentage: number
}

export interface ExportResult {
  total: number
  successCount: number
  failureCount: number
  failedFiles: { filename: string; reason: string; photoId: string }[]
}

export class ExportService {
  /**
   * Helper to load an image element from an Object URL
   */
  private static async loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Falha ao carregar imagem para exportação'))
      img.src = url
    })
  }

  /**
   * Generates formatted output filename based on original and user suffix setting
   */
  public static getExportFilename(originalName: string, suffix: string, format: string): string {
    const lastDot = originalName.lastIndexOf('.')
    const base = lastDot > 0 ? originalName.substring(0, lastDot) : originalName
    let ext = 'jpg'
    if (format === 'image/png') ext = 'png'
    else if (format === 'image/webp') ext = 'webp'

    const cleanSuffix = suffix ? suffix.trim() : ''
    return `${base}${cleanSuffix}.${ext}`
  }

  /**
   * Exports a single photo and triggers browser download
   */
  public static async exportSinglePhoto(
    photo: PhotoItem,
    settings: AppSettings
  ): Promise<void> {
    const img = await this.loadImage(photo.originalUrl)
    const quality = settings.exportQuality / 100
    const blob = await ImageEditingService.exportProcessedImage(
      img,
      photo.userAdjustments,
      settings.exportFormat,
      quality
    )

    const filename = this.getExportFilename(photo.filename, settings.exportSuffix, settings.exportFormat)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  /**
   * Exports an entire batch into a ZIP archive with progress reporting and detailed outcome metrics
   */
  public static async exportBatchToZip(
    photos: PhotoItem[],
    settings: AppSettings,
    onProgress?: (p: ExportProgress) => void
  ): Promise<ExportResult> {
    const result: ExportResult = {
      total: photos?.length || 0,
      successCount: 0,
      failureCount: 0,
      failedFiles: []
    }

    if (!photos || photos.length === 0) return result

    const zip = new JSZip()
    const folder = zip.folder('fotos_editadas_ai') || zip
    const total = photos.length
    const usedNames = new Set<string>()
    const quality = settings.exportQuality / 100

    for (let i = 0; i < total; i++) {
      const photo = photos[i]
      if (onProgress) {
        onProgress({
          current: i + 1,
          total,
          currentFilename: photo.filename,
          percentage: Math.round(((i + 1) / total) * 100)
        })
      }

      try {
        const img = await this.loadImage(photo.originalUrl)
        // Analysis-only photos already have neutral adjustments; manual changes remain valid.
        const blob = await ImageEditingService.exportProcessedImage(
          img,
          photo.userAdjustments,
          settings.exportFormat,
          quality
        )

        const desiredName = this.getExportFilename(photo.filename, settings.exportSuffix, settings.exportFormat)
        const dot = desiredName.lastIndexOf('.')
        let exportName = desiredName
        let copy = 2
        while (usedNames.has(exportName.toLowerCase())) {
          exportName = `${desiredName.slice(0, dot)}_${copy++}${desiredName.slice(dot)}`
        }
        usedNames.add(exportName.toLowerCase())
        folder.file(exportName, await blob.arrayBuffer())
        result.successCount++
      } catch (err: any) {
        console.error(`Erro ao exportar foto ${photo.filename}:`, err)
        result.failureCount++
        result.failedFiles.push({
          photoId: photo.id,
          filename: photo.filename,
          reason: err.message || 'Falha ao renderizar ou compactar imagem'
        })
      }
      // Let the browser repaint the progress between large image renders.
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }

    if (result.successCount > 0) {
      const zipContent = await zip.generateAsync({
        type: 'blob',
        compression: 'STORE'
      })

      const zipName = `lote_ai_batch_${new Date().toISOString().slice(0, 10)}.zip`
      const url = URL.createObjectURL(zipContent)
      const link = document.createElement('a')
      link.href = url
      link.download = zipName
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    }

    return result
  }
}
