import React, { useState, useEffect, useRef } from 'react'
import { Header } from './components/Header'
import { Dashboard } from './components/Dashboard'
import { BatchView } from './components/BatchView'
import { StudioEditor } from './components/StudioEditor'
import { ExportModal } from './components/ExportModal'
import { DetailEditorModal } from './components/DetailEditorModal'
import { SettingsModal } from './components/SettingsModal'
import { HistoryModal } from './components/HistoryModal'
import { DuplicateDetectionModal } from './components/DuplicateDetectionModal'
import { 
  PhotoItem, 
  AppSettings, 
  BatchSession, 
  PhotoAdjustments, 
  AIAnalysisResult,
  DEFAULT_ADJUSTMENTS 
} from './types/photo'
import { StorageService, DEFAULT_SETTINGS } from './services/storageService'
import { GeminiService } from './services/geminiService'
import { GeminiRun } from './services/geminiRun'
import type { FallbackRequest, RunStatus } from './services/geminiRun'
import { GeminiFallbackDialog } from './components/GeminiFallbackDialog'
import { analyzeImageLocally } from './services/imageAnalysisService'
import { measureImage } from './services/photoDiagnostics'
import { calibrateAnalysis } from './services/editorialCalibration'
import { planBatchHarmony } from './services/batchHarmony'
import { ImageEditingService } from './services/imageEditingService'
import { ExportService, ExportProgress } from './services/exportService'
import { createSamplePhotoFiles, createSampleDuplicatesBatch } from './utils/samplePhotos'

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => StorageService.loadSettings())
  const [history, setHistory] = useState<BatchSession[]>(() => StorageService.loadHistory())
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [selectedPhotoState, setSelectedPhoto] = useState<PhotoItem | null>(null)
  const selectedPhoto = photos.find((p) => p.id === selectedPhotoState?.id) || null
  const previewTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const [viewMode, setViewMode] = useState<'studio' | 'grid'>('studio')

  // Modals state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<'api' | 'style'>('api')
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [isEditorOpen, setIsEditorOpen] = useState(false)
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  // Processing state
  const [isProcessing, setIsProcessing] = useState(false)
  const [currentProcessingPhoto, setCurrentProcessingPhoto] = useState<PhotoItem | null>(null)
  const [isHarmonizing, setIsHarmonizing] = useState(false)
  const activeRunRef = useRef<GeminiRun | null>(null)
  const [connectionStatus, setConnectionStatus] = useState<RunStatus | null>(null)
  const [fallbackRequest, setFallbackRequest] = useState<FallbackRequest | null>(null)
  const fallbackResolver = useRef<((accepted: boolean) => void) | null>(null)

  // Export state
  const [isExporting, setIsExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null)

  // Load persistent history from IndexedDB on startup
  useEffect(() => {
    StorageService.loadHistoryAsync().then((loaded) => {
      if (loaded && loaded.length > 0) {
        setHistory(loaded)
      }
    })
  }, [])

  // Theme synchronization
  useEffect(() => {
    if (settings.theme === 'light') {
      document.documentElement.classList.add('light-theme')
    } else {
      document.documentElement.classList.remove('light-theme')
    }
  }, [settings.theme])

  // Save settings when changed
  const handleUpdateSettings = (updated: Partial<AppSettings>) => {
    const next = { ...settings, ...updated }
    setSettings(next)
    StorageService.saveSettings(next)
    if (updated.geminiApiKey !== undefined && updated.geminiApiKey !== settings.geminiApiKey && !activeRunRef.current) {
      setConnectionStatus(null)
    }
  }

  const handleToggleTheme = () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark'
    handleUpdateSettings({ theme: nextTheme })
  }

  // Load photos into current batch
  const handleFilesSelected = async (files: File[]) => {
    const newItems: PhotoItem[] = []

    for (const file of files) {
      const url = URL.createObjectURL(file)
      // Read image dimensions
      const img = new Image()
      await new Promise((resolve) => {
        img.onload = () => resolve(true)
        img.onerror = () => resolve(false)
        img.src = url
      })

      newItems.push({
        id: 'photo_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now(),
        filename: file.name,
        file,
        originalUrl: url,
        originalWidth: img.naturalWidth || 1920,
        originalHeight: img.naturalHeight || 1080,
        fileSize: file.size,
        mimeType: file.type || 'image/jpeg',
        status: 'waiting',
        progress: 0,
        userAdjustments: { ...DEFAULT_ADJUSTMENTS }
      })
    }

    setPhotos((prev) => {
      const next = [...prev, ...newItems]
      if (!selectedPhoto && next.length > 0) {
        setSelectedPhoto(next[0])
      }
      return next
    })
  }

  const handleLoadSamples = async () => {
    const sampleFiles = await createSamplePhotoFiles()
    await handleFilesSelected(sampleFiles)
  }

  // Generate test batches of configurable sizes (small: 4, medium: 12, large: 24)
  const handleGenerateTestBatch = async (count: number) => {
    const baseSamples = await createSamplePhotoFiles()
    const files: File[] = []
    for (let i = 0; i < count; i++) {
      const base = baseSamples[i % baseSamples.length]
      const ext = base.name.substring(base.name.lastIndexOf('.'))
      const nameWithoutExt = base.name.substring(0, base.name.lastIndexOf('.'))
      const newName = `${nameWithoutExt}_#${i + 1}${ext}`
      files.push(new File([base], newName, { type: base.type }))
    }
    await handleFilesSelected(files)
  }

  // Helper to safely update a single photo's status and progress
  const updatePhoto = (id: string, updates: Partial<PhotoItem>) => {
    setPhotos((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...updates } : p))
    )
  }

  const resolveFallback = (accepted: boolean) => {
    const resolve = fallbackResolver.current
    fallbackResolver.current = null
    setFallbackRequest(null)
    resolve?.(accepted)
  }

  const beginRun = () => {
    if (activeRunRef.current) return null
    const run = new GeminiRun(
      (request) => new Promise<boolean>((resolve) => {
        fallbackResolver.current = resolve
        setFallbackRequest(request)
      }),
      setConnectionStatus
    )
    activeRunRef.current = run
    setIsProcessing(true)
    return run
  }

  const finishRun = (run: GeminiRun) => {
    if (activeRunRef.current !== run) return
    resolveFallback(false)
    activeRunRef.current = null
    setIsProcessing(false)
    setIsHarmonizing(false)
    setCurrentProcessingPhoto(null)
  }

  const handleCancelProcessing = () => {
    activeRunRef.current?.stop('Processamento pausado pelo usuário.')
    resolveFallback(false)
  }

  // Local processing is available exclusively through the run's consent gate.
  const processSinglePhoto = async (photo: PhotoItem, run: GeminiRun): Promise<PhotoItem> => {
    let progress = 5
    let ticker: ReturnType<typeof setInterval> | undefined
    try {
      run.signal.throwIfAborted()
      updatePhoto(photo.id, {
        status: 'analyzing', statusMessage: 'Carregando imagem...', progress, errorMessage: undefined
      })
      const img = new Image()
      img.crossOrigin = 'anonymous'
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Não foi possível abrir a imagem original.'))
        img.src = photo.originalUrl
      })
      run.signal.throwIfAborted()
      progress = 15
      const statusMessage = () => run.mode === 'awaiting' ? 'Aguardando sua decisão sobre o Gemini...'
        : run.mode === 'local' ? 'Analisando com o motor heurístico autorizado...'
        : 'Analisando iluminação e cores com Gemini...'
      updatePhoto(photo.id, { statusMessage: statusMessage(), progress })
      ticker = setInterval(() => {
        if (run.signal.aborted) return
        if (run.mode !== 'awaiting') progress = Math.min(78, progress + (progress < 35 ? 3 : progress < 58 ? 2 : 1))
        updatePhoto(photo.id, { progress, statusMessage: statusMessage() })
      }, 150)

      const diagnostics = measureImage(img)
      const rawAnalysis = await run.execute(
        (signal) => GeminiService.analyzePhoto(photo.file, {
          apiKey: settings.geminiApiKey,
          styleProfile: settings.styleProfile,
          customInstruction: settings.customInstruction,
          diagnostics,
          signal
        }),
        () => {
          updatePhoto(photo.id, { statusMessage: 'Analisando com o motor heurístico autorizado...' })
          return analyzeImageLocally(img, settings.styleProfile, diagnostics)
        }
      )
      clearInterval(ticker)
      run.signal.throwIfAborted()
      const analysis = calibrateAnalysis(rawAnalysis, diagnostics, settings.styleProfile, settings.autoEditStrength)

      updatePhoto(photo.id, {
        analysis, status: 'editing', statusMessage: 'Aplicando correções de balanço e exposição...', progress: 84
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
      run.signal.throwIfAborted()
      const adjustmentsToApply = settings.analysisOnlyMode ? { ...DEFAULT_ADJUSTMENTS } : analysis.recommended_edit
      updatePhoto(photo.id, { statusMessage: 'Renderizando nitidez e curvas fotográficas...', progress: 94 })
      const editedUrl = ImageEditingService.generatePreviewUrl(img, adjustmentsToApply, 800)
      run.signal.throwIfAborted()

      const updatedItem: PhotoItem = {
        ...photo,
        analysis,
        userAdjustments: adjustmentsToApply,
        editedUrl,
        isOnlyAnalyzed: settings.analysisOnlyMode,
        status: 'completed',
        statusMessage: analysis.simulated ? 'Concluído com motor heurístico' : 'Concluído com Gemini',
        errorMessage: undefined,
        progress: 100
      }
      StorageService.recordPhotoProcessed(!analysis.simulated)
      setPhotos((prev) => prev.map((p) => p.id === photo.id ? updatedItem : p))
      return updatedItem
    } catch (err) {
      const paused = run.signal.aborted
      const updatedItem: PhotoItem = {
        ...photo,
        status: paused ? (photo.status === 'completed' ? 'completed' : 'waiting') : 'error',
        statusMessage: paused ? 'Pausado pelo usuário' : 'Não foi possível processar a foto',
        errorMessage: paused ? undefined : err instanceof Error ? err.message : 'Erro durante a análise',
        progress: paused && photo.status === 'completed' ? 100 : 0
      }
      setPhotos((prev) => prev.map((p) => p.id === photo.id ? updatedItem : p))
      return updatedItem
    } finally {
      if (ticker !== undefined) clearInterval(ticker)
    }
  }

  // This optional final pass never modifies originals, older batches, or manual edits.
  const harmonizeProcessed = async (processed: PhotoItem[], run: GeminiRun) => {
    const plan = planBatchHarmony(processed)
    if (!plan.size) return
    setIsHarmonizing(true)
    setCurrentProcessingPhoto(null)
    for (const photo of processed) {
      if (run.signal.aborted) break
      const analysis = plan.get(photo.id)
      if (!analysis) continue
      try {
        const userAdjustments = photo.isOnlyAnalyzed ? photo.userAdjustments : analysis.recommended_edit
        let editedUrl = photo.editedUrl
        if (!photo.isOnlyAnalyzed) {
          const img = new Image()
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve()
            img.onerror = () => reject(new Error('Prévia indisponível'))
            img.src = photo.originalUrl
          })
          if (run.signal.aborted) break
          editedUrl = ImageEditingService.generatePreviewUrl(img, userAdjustments, 800)
        }
        // A changed reference means this photo was independently edited after completion.
        setPhotos(prev => prev.map(p =>
          p.id === photo.id && p.status === 'completed' && p.analysis === photo.analysis &&
          p.userAdjustments === photo.userAdjustments
            ? { ...p, analysis, userAdjustments, editedUrl }
            : p))
      } catch {
        // A failed preview must not invalidate a previously successful photo.
      }
      await new Promise(resolve => setTimeout(resolve, 0))
    }
  }

  // Every batch (including individual/batch retries) must pass the real image preflight.
  const handleStartProcessing = async (ids?: string[]) => {
    if (activeRunRef.current) return
    const pendingPhotos = photos.filter((p) =>
      ids ? ids.includes(p.id) && p.status !== 'analyzing' && p.status !== 'editing' : p.status === 'waiting' || p.status === 'error')
    if (pendingPhotos.length === 0) return

    const usage = StorageService.loadUsage()
    if (usage.dailyCount >= (settings.dailyLimit || 100)) {
      if (!confirm(`Você atingiu o limite de uso diário configurado (${usage.dailyCount} / ${settings.dailyLimit || 100} fotos hoje). Deseja continuar o processamento deste lote?`)) return
    }

    const run = beginRun()
    if (!run) return
    let started = false
    try {
      await run.preflight((signal) => GeminiService.checkConnection(settings.geminiApiKey, signal))
      started = true
      const maxConcurrency = Math.max(1, Math.min(3, settings.maxConcurrency || 2))
      let currentIndex = 0
      const processed: PhotoItem[] = []
      const runWorker = async () => {
        while (currentIndex < pendingPhotos.length && !run.signal.aborted) {
          const item = pendingPhotos[currentIndex++]
          setCurrentProcessingPhoto(item)
          const completed = await processSinglePhoto(item, run)
          if (completed.status === 'completed' && !run.signal.aborted) processed.push(completed)
        }
      }
      await Promise.all(Array.from({ length: maxConcurrency }, () => runWorker()))
      if (!run.signal.aborted && settings.batchConsistency && processed.length > 1) await harmonizeProcessed(processed, run)
    } catch (error) {
      if (!run.signal.aborted) run.stop(error instanceof Error ? error.message : 'Não foi possível iniciar o processamento.')
    } finally {
      finishRun(run)
    }

    if (!started) return
    // Preserve completed results in history even when the remaining queue was paused.
    setPhotos((currentPhotos) => {
      const completed = currentPhotos.filter((p) => p.status === 'completed').length
      if (completed > 0) {
        const batchSession: BatchSession = {
          id: 'batch_' + Date.now(),
          name: `Lote ${new Date().toLocaleDateString('pt-BR')} (${completed} fotos)`,
          date: new Date().toLocaleDateString('pt-BR'),
          timestamp: Date.now(),
          photosCount: currentPhotos.length,
          totalBytes: currentPhotos.reduce((a, b) => a + b.fileSize, 0),
          status: completed === currentPhotos.length ? 'completed' : 'partial_error',
          photos: currentPhotos
        }
        StorageService.saveBatchToHistory(batchSession).then(() => {
          StorageService.loadHistoryAsync().then(setHistory)
        })
      }
      return currentPhotos
    })
  }

  const handleRetryPhoto = (photoId: string) => handleStartProcessing([photoId])

  const handleRetryFailedPhotos = () => handleStartProcessing(photos.filter(p => p.status === 'error').map(p => p.id))

  const handleReanalyze = async (
    photo: PhotoItem,
    adjustments: PhotoAdjustments,
    feedback: string
  ): Promise<AIAnalysisResult | null> => {
    const run = beginRun()
    if (!run) return null
    try {
      await run.preflight((signal) => GeminiService.checkConnection(settings.geminiApiKey, signal))
      return await run.execute(
        (signal) => GeminiService.reanalyzePhoto(photo.file, adjustments, feedback, settings.geminiApiKey, signal, settings.styleProfile, photo.analysis?.diagnostics),
        () => GeminiService.applyLocalReanalysis(adjustments, feedback, photo.analysis)
      )
    } catch (error) {
      if (run.signal.aborted) return null
      run.stop(error instanceof Error ? error.message : 'Não foi possível concluir a reanálise.')
      throw error
    } finally {
      finishRun(run)
    }
  }

  const handleRemovePhoto = (photoId: string) => {
    if (activeRunRef.current) return
    setPhotos((prev) => {
      const removed = prev.find((p) => p.id === photoId)
      if (removed?.originalUrl) URL.revokeObjectURL(removed.originalUrl)
      const remaining = prev.filter((p) => p.id !== photoId)
      if (selectedPhoto?.id === photoId) {
        setSelectedPhoto(remaining.length > 0 ? remaining[0] : null)
      }
      return remaining
    })
  }

  const handleClearBatch = () => {
    if (activeRunRef.current) return
    if (confirm('Deseja realmente remover todas as fotos deste lote?')) {
      photos.forEach((p) => URL.revokeObjectURL(p.originalUrl))
      setPhotos([])
      setSelectedPhoto(null)
      setViewMode('studio')
    }
  }

  // Remove duplicate photos keeping the best photo in each group
  const handleRemoveDuplicates = (photoIdsToRemove: string[]) => {
    if (activeRunRef.current) return
    if (photoIdsToRemove.length === 0) return

    setPhotos((prev) => {
      const remaining: PhotoItem[] = []
      for (const p of prev) {
        if (photoIdsToRemove.includes(p.id)) {
          if (p.originalUrl) URL.revokeObjectURL(p.originalUrl)
        } else {
          remaining.push(p)
        }
      }

      if (selectedPhoto && photoIdsToRemove.includes(selectedPhoto.id)) {
        setSelectedPhoto(remaining.length > 0 ? remaining[0] : null)
      }

      return remaining
    })

    setToastMessage(
      `${photoIdsToRemove.length} ${
        photoIdsToRemove.length === 1 ? 'foto duplicada removida' : 'fotos duplicadas removidas'
      }. As melhores fotos foram mantidas com sucesso!`
    )
    setTimeout(() => setToastMessage(null), 4500)
  }

  const handleLoadDuplicateSamples = async () => {
    const sampleFiles = await createSampleDuplicatesBatch()
    await handleFilesSelected(sampleFiles)
  }

  // Wait for decoding and debounce thumbnails during slider movement.
  const queuePreview = (photo: PhotoItem, adjustments: PhotoAdjustments) => {
    const pending = previewTimers.current.get(photo.id)
    if (pending !== undefined) clearTimeout(pending)
    const timer = setTimeout(async () => {
      previewTimers.current.delete(photo.id)
      try {
        const img = new Image()
        img.src = photo.originalUrl
        await img.decode()
        // Only the newest adjustment set may publish a thumbnail.
        const editedUrl = ImageEditingService.generatePreviewUrl(img, adjustments, 800)
        setPhotos((prev) => prev.map((p) =>
          p.id === photo.id && p.originalUrl === photo.originalUrl && p.userAdjustments === adjustments
            ? { ...p, editedUrl }
            : p
        ))
      } catch (err) {
        console.warn(`Não foi possível atualizar a prévia de ${photo.filename}:`, err)
      }
    }, 120)
    previewTimers.current.set(photo.id, timer)
  }

  useEffect(() => {
    const timers = previewTimers.current
    return () => {
      timers.forEach(clearTimeout)
      timers.clear()
    }
  }, [])

  // Apply the same adjustments across the batch, leaving originals untouched.
  const handleApplyAdjustmentsToBatch = (newAdjustments: PhotoAdjustments) => {
    const applied = { ...newAdjustments }
    setPhotos((prev) => prev.map((p) => ({
      ...p,
      userAdjustments: applied,
      isOnlyAnalyzed: false,
      lastUpdated: Date.now()
    })))
    photos.forEach((photo) => queuePreview(photo, applied))
  }

  // Batch Export to ZIP
  const handleExportBatch = async () => {
    const completed = photos.filter((p) => p.status === 'completed')
    if (activeRunRef.current || completed.length === 0) return

    setIsExporting(true)
    setExportProgress({ current: 0, total: completed.length, currentFilename: '', percentage: 0 })

    try {
      await ExportService.exportBatchToZip(completed, settings, (p) => {
        setExportProgress(p)
      })

      // Section 27: Privacy - cleanup if configured
      if (settings.deleteAfterExport) {
        // Clear object URLs and notify user
        setTimeout(() => {
          setExportProgress(null)
          setIsExporting(false)
        }, 1500)
      } else {
        setIsExporting(false)
        setExportProgress(null)
      }
    } catch (err: any) {
      alert(`Erro na exportação: ${err.message || 'Falha ao gerar ZIP'}`)
      setIsExporting(false)
      setExportProgress(null)
    }
  }

  // Update manual adjustments for a photo
  const handleUpdatePhotoAdjustments = (
    photoId: string,
    newAdjustments: PhotoAdjustments,
    newAnalysis?: any
  ) => {
    const photo = photos.find((p) => p.id === photoId)
    if (!photo) return
    const applied = { ...newAdjustments }
    setPhotos((prev) => prev.map((p) => p.id === photoId ? {
      ...p,
      userAdjustments: applied,
      analysis: newAnalysis || p.analysis,
      isOnlyAnalyzed: false,
      lastUpdated: Date.now()
    } : p))
    queuePreview(photo, applied)
  }

  // Restore past batch from history
  const handleSelectHistoryBatch = (batch: BatchSession) => {
    if (activeRunRef.current) return
    setPhotos(batch.photos)
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] transition-colors duration-200">
      {/* Top Header */}
      <Header
        settings={settings}
        connectionStatus={connectionStatus}
        isProcessing={isProcessing}
        onOpenSettings={() => { setSettingsTab('api'); setIsSettingsOpen(true) }}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onToggleTheme={handleToggleTheme}
        historyCount={history.length}
        hasPhotos={photos.length > 0}
        viewMode={viewMode}
        onToggleViewMode={() => setViewMode((v) => (v === 'studio' ? 'grid' : 'studio'))}
      />

      {isHarmonizing && (
        <div role="status" className="px-4 py-2 text-center text-xs font-semibold border-b border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--text-primary)]">
          Harmonizando cores de fotografias com iluminação semelhante…
        </div>
      )}
      {/* Main View Area (Studio Editor is the primary editing workspace) */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {photos.length === 0 ? (
          <div className="pb-16 overflow-y-auto">
            <Dashboard
              onFilesSelected={handleFilesSelected}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onLoadSamples={handleLoadSamples}
            />
          </div>
        ) : viewMode === 'studio' ? (
          <StudioEditor
            photos={photos}
            selectedPhoto={selectedPhoto || photos[0]}
            isProcessing={isProcessing}
            currentProcessingPhoto={photos.find((p) => p.id === currentProcessingPhoto?.id) || currentProcessingPhoto}
            settings={settings}
            onOpenAnalysisSettings={() => { setSettingsTab('style'); setIsSettingsOpen(true) }}
            onSelectPhoto={(photo) => setSelectedPhoto(photo)}
            onUpdatePhotoAdjustments={handleUpdatePhotoAdjustments}
            onReanalyze={handleReanalyze}
            onApplyAdjustmentsToBatch={handleApplyAdjustmentsToBatch}
            onStartProcessing={() => handleStartProcessing()}
            onCancelProcessing={handleCancelProcessing}
            onOpenExportModal={() => { if (!activeRunRef.current) setIsExportModalOpen(true) }}
            onExportSinglePhoto={(photo) => { if (!activeRunRef.current) void ExportService.exportSinglePhoto(photo, settings) }}
            onSwitchToGridView={() => setViewMode('grid')}
            onAddMorePhotos={handleFilesSelected}
            onRemovePhoto={handleRemovePhoto}
            onRetryPhoto={handleRetryPhoto}
            onClearBatch={handleClearBatch}
            onOpenDuplicateModal={() => setIsDuplicateModalOpen(true)}
          />
        ) : (
          <div className="pb-16 overflow-y-auto">
            <BatchView
              photos={photos}
              isProcessing={isProcessing}
              isExporting={isExporting}
              exportProgress={exportProgress}
              currentProcessingPhoto={photos.find((p) => p.id === currentProcessingPhoto?.id) || currentProcessingPhoto}
              settings={settings}
              onOpenAnalysisSettings={() => { setSettingsTab('style'); setIsSettingsOpen(true) }}
              onStartProcessing={() => handleStartProcessing()}
              onCancelProcessing={handleCancelProcessing}
              onExportBatch={handleExportBatch}
              onOpenExportModal={() => { if (!activeRunRef.current) setIsExportModalOpen(true) }}
              onSwitchToStudioView={() => setViewMode('studio')}
              onClearBatch={handleClearBatch}
              onSelectPhoto={(photo) => {
                setSelectedPhoto(photo)
                setViewMode('studio')
              }}
              onRetryPhoto={handleRetryPhoto}
              onRetryFailedPhotos={handleRetryFailedPhotos}
              onRemovePhoto={handleRemovePhoto}
              onAddMorePhotos={handleFilesSelected}
              onGenerateTestBatch={handleGenerateTestBatch}
              onOpenDuplicateModal={() => setIsDuplicateModalOpen(true)}
              onLoadDuplicateSamples={handleLoadDuplicateSamples}
            />
          </div>
        )}
      </main>

      {/* Advanced Batch Export Modal (Requirement 6) */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        photos={photos}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onRetryFailedPhotos={(failedIds) => {
          setIsExportModalOpen(false)
          void handleStartProcessing(failedIds)
        }}
      />

      {/* Duplicate & Burst Detection Modal (Keeps the best photo) */}
      <DuplicateDetectionModal
        isOpen={isDuplicateModalOpen}
        onClose={() => setIsDuplicateModalOpen(false)}
        photos={photos}
        onRemoveDuplicates={handleRemoveDuplicates}
      />

      {/* Detail Photo Inspector & Split Comparison Modal */}
      {isEditorOpen && selectedPhoto && (
        <DetailEditorModal
          photo={selectedPhoto}
          photos={photos}
          isOpen={isEditorOpen}
          onClose={() => {
            setIsEditorOpen(false)
            setSelectedPhoto(null)
          }}
          settings={settings}
          onUpdatePhotoAdjustments={handleUpdatePhotoAdjustments}
            onReanalyze={handleReanalyze}
          onNavigatePhoto={(p) => setSelectedPhoto(p)}
        />
      )}

      {/* Settings Modal */}
      {isSettingsOpen && <SettingsModal
        isOpen={true}
        initialTab={settingsTab}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onSave={(updated) => handleUpdateSettings(updated)}
      />}

      {/* History Modal */}
      <HistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        history={history}
        onSelectBatch={(batch) => {
          handleSelectHistoryBatch(batch)
          if (batch.photos && batch.photos.length > 0) {
            setSelectedPhoto(batch.photos[0])
            setViewMode('studio')
          }
        }}
        onClearHistory={() => {
          StorageService.clearHistory()
          setHistory([])
        }}
      />

      {fallbackRequest && (
        <GeminiFallbackDialog request={fallbackRequest} onDecision={resolveFallback} />
      )}

      {/* Toast Notification Alert */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-60 max-w-md p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[#00509E] text-white shadow-2xl shadow-[#00509E]/30 flex items-center gap-3 animate-fade-in">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
            ✓
          </div>
          <p className="text-xs font-semibold leading-relaxed">
            {toastMessage}
          </p>
        </div>
      )}
    </div>
  )
}

export default App
