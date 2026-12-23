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
  DEFAULT_ADJUSTMENTS 
} from './types/photo'
import { StorageService, DEFAULT_SETTINGS } from './services/storageService'
import { GeminiService } from './services/geminiService'
import { analyzeImageLocally } from './services/imageAnalysisService'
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
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [isEditorOpen, setIsEditorOpen] = useState(false)
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  // Processing state
  const [isProcessing, setIsProcessing] = useState(false)
  const [currentProcessingPhoto, setCurrentProcessingPhoto] = useState<PhotoItem | null>(null)
  const isCancelledRef = useRef(false)
  const abortControllerRef = useRef<AbortController | null>(null)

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

  // Process a single photo item with continuous, realistic progress tracking
  const processSinglePhoto = async (photo: PhotoItem): Promise<PhotoItem> => {
    let currentProgress = 5
    updatePhoto(photo.id, {
      status: 'analyzing',
      statusMessage: 'Carregando e decodificando imagem...',
      progress: currentProgress
    })

    // 1. Load Image Element for analysis & canvas rendering
    const img = new Image()
    img.crossOrigin = 'anonymous'
    await new Promise((resolve) => {
      img.onload = () => resolve(true)
      img.onerror = () => resolve(false)
      img.src = photo.originalUrl
    })

    currentProgress = 15
    updatePhoto(photo.id, {
      statusMessage: 'Iniciando análise com IA...',
      progress: currentProgress
    })

    // Continuous ticker that smoothly advances progress during Gemini's network latency
    let tickerInterval: any = null
    tickerInterval = setInterval(() => {
      if (isCancelledRef.current) {
        clearInterval(tickerInterval)
        return
      }
      if (currentProgress < 78) {
        const step = currentProgress < 35 ? 3 : currentProgress < 58 ? 2 : 1
        currentProgress = Math.min(78, currentProgress + step)

        let msg = 'Analisando iluminação e sombras com Gemini...'
        if (currentProgress >= 32 && currentProgress < 50) {
          msg = 'Avaliando contraste e balanço de branco...'
        } else if (currentProgress >= 50 && currentProgress < 68) {
          msg = 'Calculando tons de pele e saturação...'
        } else if (currentProgress >= 68) {
          msg = 'Finalizando diagnóstico fotográfico...'
        }

        updatePhoto(photo.id, {
          progress: currentProgress,
          statusMessage: msg
        })
      }
    }, 130)

    try {
      // Check if user cancelled
      if (isCancelledRef.current) {
        updatePhoto(photo.id, { status: 'waiting', progress: 0, statusMessage: 'Pausado' })
        return { ...photo, status: 'waiting', progress: 0 }
      }

      // 2. Call Gemini API
      const analysis = await GeminiService.analyzePhoto(photo.file, {
        apiKey: settings.geminiApiKey,
        styleProfile: settings.styleProfile,
        customInstruction: settings.customInstruction,
        imgElement: img,
        signal: abortControllerRef.current?.signal
      })

      if (tickerInterval) clearInterval(tickerInterval)

      // Check if user cancelled while waiting
      if (isCancelledRef.current) {
        updatePhoto(photo.id, { status: 'waiting', progress: 0, statusMessage: 'Pausado' })
        return { ...photo, status: 'waiting', progress: 0 }
      }

      // 3. Mark as editing (84%)
      currentProgress = 84
      updatePhoto(photo.id, {
        analysis,
        status: 'editing',
        statusMessage: 'Aplicando correções de balanço e exposição...',
        progress: currentProgress
      })

      // Small async yield to allow UI repaint
      await new Promise((r) => setTimeout(r, 50))

      // 4. If analysis-only mode, don't apply edits
      const adjustmentsToApply = settings.analysisOnlyMode
        ? { ...DEFAULT_ADJUSTMENTS }
        : analysis.recommended_edit

      // 5. Render preview URL non-destructively (94%)
      currentProgress = 94
      updatePhoto(photo.id, {
        status: 'editing',
        statusMessage: 'Renderizando nitidez e curvas fotográficas...',
        progress: currentProgress
      })

      const editedUrl = ImageEditingService.generatePreviewUrl(img, adjustmentsToApply, 800)

      await new Promise((r) => setTimeout(r, 40))

      const updatedItem: PhotoItem = {
        ...photo,
        analysis,
        userAdjustments: adjustmentsToApply,
        editedUrl,
        isOnlyAnalyzed: settings.analysisOnlyMode,
        status: 'completed',
        statusMessage: 'Concluído com sucesso',
        progress: 100
      }

      // Record successful processing for cost monitoring
      StorageService.recordPhotoProcessed(Boolean(analysis && !analysis.simulated))

      setPhotos((prev) => prev.map((p) => (p.id === photo.id ? updatedItem : p)))
      return updatedItem
    } catch (err: any) {
      if (tickerInterval) clearInterval(tickerInterval)

      // Clean cancellation / abort handling
      if (isCancelledRef.current || err.name === 'AbortError') {
        const pausedItem: PhotoItem = {
          ...photo,
          status: 'waiting',
          statusMessage: 'Pausado pelo usuário',
          progress: 0
        }
        setPhotos((prev) => prev.map((p) => (p.id === photo.id ? pausedItem : p)))
        return pausedItem
      }

      console.error(`Erro ao processar foto ${photo.filename}:`, err)
      try {
        currentProgress = 85
        updatePhoto(photo.id, {
          status: 'editing',
          statusMessage: 'Calculando ajustes otimizados locais...',
          progress: currentProgress
        })
        const fallbackAnalysis = await analyzeImageLocally(img, settings.styleProfile, settings.customInstruction)
        const adjustmentsToApply = settings.analysisOnlyMode ? { ...DEFAULT_ADJUSTMENTS } : fallbackAnalysis.recommended_edit
        const editedUrl = ImageEditingService.generatePreviewUrl(img, adjustmentsToApply, 800)
        const recoveredItem: PhotoItem = {
          ...photo,
          analysis: fallbackAnalysis,
          userAdjustments: adjustmentsToApply,
          editedUrl,
          isOnlyAnalyzed: settings.analysisOnlyMode,
          status: 'completed',
          statusMessage: 'Concluído com ajustes heurísticos',
          progress: 100
        }
        StorageService.recordPhotoProcessed(false)
        setPhotos((prev) => prev.map((p) => (p.id === photo.id ? recoveredItem : p)))
        return recoveredItem
      } catch (fallbackErr) {
        let msg = err.message || 'Erro durante a análise'
        if (msg.includes('quota') || msg.includes('RESOURCE_EXHAUSTED')) {
          msg = 'Limite temporário da cota da API Gemini.'
        }
        const errorItem: PhotoItem = {
          ...photo,
          status: 'error',
          errorMessage: msg,
          progress: 0
        }
        setPhotos((prev) => prev.map((p) => (p.id === photo.id ? errorItem : p)))
        return errorItem
      }
    }
  }

  // Batch Processing Queue with Concurrency
  const handleStartProcessing = async () => {
    if (photos.length === 0 || isProcessing) return

    // Verify daily limit
    const usage = StorageService.loadUsage()
    if (usage.dailyCount >= (settings.dailyLimit || 100)) {
      const proceed = confirm(`Você atingiu o limite de uso diário configurado (${usage.dailyCount} / ${settings.dailyLimit || 100} fotos hoje). Deseja continuar o processamento deste lote?`)
      if (!proceed) return
    }

    setIsProcessing(true)
    isCancelledRef.current = false
    abortControllerRef.current = new AbortController()

    const pendingPhotos = photos.filter((p) => p.status === 'waiting' || p.status === 'error')
    const maxConcurrency = Math.max(1, Math.min(3, settings.maxConcurrency || 2))
    let currentIndex = 0

    const runWorker = async () => {
      while (currentIndex < pendingPhotos.length && !isCancelledRef.current) {
        const item = pendingPhotos[currentIndex++]
        if (!item) break
        setCurrentProcessingPhoto(item)
        await processSinglePhoto(item)
      }
    }

    const workers = []
    for (let i = 0; i < maxConcurrency; i++) {
      workers.push(runWorker())
    }

    await Promise.all(workers)

    setIsProcessing(false)
    setCurrentProcessingPhoto(null)

    // Save batch to history with IndexedDB blob persistence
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
          status: 'completed',
          photos: currentPhotos
        }
        StorageService.saveBatchToHistory(batchSession).then(() => {
          StorageService.loadHistoryAsync().then(setHistory)
        })
      }
      return currentPhotos
    })
  }

  const handleCancelProcessing = () => {
    isCancelledRef.current = true
    abortControllerRef.current?.abort()
    setIsProcessing(false)
    setCurrentProcessingPhoto(null)
  }

  // Retry individual photo
  const handleRetryPhoto = async (photoId: string) => {
    const target = photos.find((p) => p.id === photoId)
    if (!target) return
    setCurrentProcessingPhoto(target)
    await processSinglePhoto(target)
    setCurrentProcessingPhoto(null)
  }

  const handleRetryFailedPhotos = () => {
    setPhotos((prev) =>
      prev.map((p) => (p.status === 'error' ? { ...p, status: 'waiting', errorMessage: undefined } : p))
    )
    setTimeout(() => handleStartProcessing(), 100)
  }

  const handleRemovePhoto = (photoId: string) => {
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
    if (confirm('Deseja realmente remover todas as fotos deste lote?')) {
      photos.forEach((p) => URL.revokeObjectURL(p.originalUrl))
      setPhotos([])
      setSelectedPhoto(null)
      setViewMode('studio')
    }
  }

  // Remove duplicate photos keeping the best photo in each group
  const handleRemoveDuplicates = (photoIdsToRemove: string[]) => {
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
    if (completed.length === 0) return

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
    setPhotos(batch.photos)
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] transition-colors duration-200">
      {/* Top Header */}
      <Header
        settings={settings}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onToggleTheme={handleToggleTheme}
        historyCount={history.length}
        hasPhotos={photos.length > 0}
        viewMode={viewMode}
        onToggleViewMode={() => setViewMode((v) => (v === 'studio' ? 'grid' : 'studio'))}
      />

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
            onSelectPhoto={(photo) => setSelectedPhoto(photo)}
            onUpdatePhotoAdjustments={handleUpdatePhotoAdjustments}
            onApplyAdjustmentsToBatch={handleApplyAdjustmentsToBatch}
            onStartProcessing={handleStartProcessing}
            onCancelProcessing={handleCancelProcessing}
            onOpenExportModal={() => setIsExportModalOpen(true)}
            onExportSinglePhoto={(photo) => ExportService.exportSinglePhoto(photo, settings)}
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
              onStartProcessing={handleStartProcessing}
              onCancelProcessing={handleCancelProcessing}
              onExportBatch={handleExportBatch}
              onOpenExportModal={() => setIsExportModalOpen(true)}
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
          setPhotos((prev) =>
            prev.map((p) => (failedIds.includes(p.id) ? { ...p, status: 'waiting', errorMessage: undefined } : p))
          )
          setTimeout(() => handleStartProcessing(), 100)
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
          onNavigatePhoto={(p) => setSelectedPhoto(p)}
        />
      )}

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onSave={(updated) => handleUpdateSettings(updated)}
      />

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
