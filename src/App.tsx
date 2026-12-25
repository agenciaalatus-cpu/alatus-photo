import { useState, useEffect, useRef } from 'react'
import { Header } from './components/Header'
import { Dashboard } from './components/Dashboard'
import { BatchView } from './components/BatchView'
import { StudioEditor } from './components/StudioEditor'
import { ExportModal } from './components/ExportModal'
import { SettingsModal } from './components/SettingsModal'
import { HistoryModal } from './components/HistoryModal'
import { DuplicateDetectionModal } from './components/DuplicateDetectionModal'
import { 
  PhotoItem, 
  AppSettings, 
  BatchSession, 
  PhotoAdjustments, 
  AIAnalysisResult, ReviewMark,
  DEFAULT_ADJUSTMENTS 
} from './types/photo'
import { StorageService } from './services/storageService'
import { GeminiService } from './services/geminiService'
import { GeminiRun } from './services/geminiRun'
import type { FallbackRequest, RunStatus } from './services/geminiRun'
import { GeminiFallbackDialog } from './components/GeminiFallbackDialog'
import { analyzeImageLocally } from './services/imageAnalysisService'
import { samplePhotoPixels, measurePixels } from './services/photoDiagnostics'
import { selectMasksForAutomaticEdit } from './services/localMasks'
import { calibrateAnalysis } from './services/editorialCalibration'
import { applyColorPreset, type ColorPreset } from './services/colorPresets'
import { planBatchHarmony } from './services/batchHarmony'
import { ImageEditingService } from './services/imageEditingService'
import { ExportService } from './services/exportService'
import { createSamplePhotoFiles } from './utils/samplePhotos'

import { DEFAULT_FILTER, emptyTimeline, toggleSelection, resolveScope, manualChange, pushEdit, stepTimeline, applyEditTransaction, mergeAdjustmentGroups, isReady, type EditTransaction, type AdjustmentGroup } from './services/workspaceFlow'
import type { WorkspaceActions } from './components/WorkspaceToolbar'

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => StorageService.loadSettings())
  const [history, setHistory] = useState<BatchSession[]>(() => StorageService.loadHistory())
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [selectedPhotoState, setSelectedPhoto] = useState<PhotoItem | null>(null)
  const selectedPhoto = photos.find((p) => p.id === selectedPhotoState?.id) || null
  const previewTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const [viewMode, setViewMode] = useState<'studio' | 'grid'>('studio')

  const [selection,setSelection] = useState<Set<string>>(new Set())
  const [filter,setFilter] = useState({...DEFAULT_FILTER})
  const [timeline,setTimeline] = useState(emptyTimeline)
  const timelineRef = useRef(timeline)
  const latestPhotos = useRef(photos)
  useEffect(()=>{latestPhotos.current=photos},[photos])
  const sessionId = useRef('batch_'+crypto.randomUUID())
  const [isSaving,setIsSaving] = useState(false)
  const savingRef = useRef(false)
  const [saveAfterRun,setSaveAfterRun] = useState(false)
  const [exportScope,setExportScope] = useState<string[]|undefined>()
  const toastTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const notify=(message:string)=>{setToastMessage(message);clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToastMessage(null),4500)}
  const resetTimeline=()=>{timelineRef.current=emptyTimeline();setTimeline(timelineRef.current)}
  const resetWorkspace=()=>{resetTimeline();setSelection(new Set());setFilter({...DEFAULT_FILTER})}
  const saveSession = async (snapshot: PhotoItem[], showToast=true) => {
    if(!snapshot.length||savingRef.current||activeRunRef.current)return
    savingRef.current=true;setIsSaving(true)
    try {
      const ready=snapshot.filter(isReady).length
      const now=Date.now()
      const batch:BatchSession={id:sessionId.current,name:`Lote ${new Date(now).toLocaleDateString('pt-BR')} (${snapshot.length} fotos)`,date:new Date(now).toLocaleDateString('pt-BR'),timestamp:now,photosCount:snapshot.length,totalBytes:snapshot.reduce((sum,p)=>sum+p.fileSize,0),status:ready===snapshot.length?'completed':ready?'partial_error':'draft',photos:snapshot}
      await StorageService.saveBatchToHistory(batch)
      setHistory(await StorageService.loadHistoryAsync())
      if(showToast)notify('Sessão salva neste navegador, com os originais e seus ajustes.')
    } catch {notify('Não foi possível salvar a sessão. Verifique o espaço disponível do navegador.')}
    finally{savingRef.current=false;setIsSaving(false)}
  }

  // Modals state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<'api' | 'style'>('api')
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  // Processing state
  const [isProcessing, setIsProcessing] = useState(false)
  const [isHarmonizing, setIsHarmonizing] = useState(false)
  const activeRunRef = useRef<GeminiRun | null>(null)
  const [connectionStatus, setConnectionStatus] = useState<RunStatus | null>(null)
  const [fallbackRequest, setFallbackRequest] = useState<FallbackRequest | null>(null)
  const fallbackResolver = useRef<((accepted: boolean) => void) | null>(null)


  useEffect(()=>{if(saveAfterRun&&!isProcessing&&!isSaving){setSaveAfterRun(false);if(photos.some(isReady))void saveSession(photos,false)}},[saveAfterRun,isProcessing,isSaving,photos])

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
    if(activeRunRef.current)return
    const newItems: PhotoItem[] = []
    let rejected=0

    for (const file of files) {
      const url = URL.createObjectURL(file)
      // Read image dimensions
      const img = new Image()
      await new Promise((resolve) => {
        img.onload = () => resolve(true)
        img.onerror = () => resolve(false)
        img.src = url
      })

      if(!img.naturalWidth||!img.naturalHeight){URL.revokeObjectURL(url);rejected++;continue}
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

    if(rejected)notify(`${rejected} arquivo(s) não puderam ser abertos.`)
    if(activeRunRef.current){newItems.forEach(p=>URL.revokeObjectURL(p.originalUrl));return}
    if(!selectedPhoto&&newItems.length)setSelectedPhoto(newItems[0])
    setPhotos(prev=>[...prev,...newItems])
  }

  const handleLoadSamples = async () => {
    const sampleFiles = await createSamplePhotoFiles()
    await handleFilesSelected(sampleFiles)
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

      const sample = samplePhotoPixels(img)
      const diagnostics = measurePixels(sample)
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
      const analysis = calibrateAnalysis(rawAnalysis, diagnostics, settings.styleProfile, settings.autoEditStrength, sample)

      updatePhoto(photo.id, {
        analysis, status: 'editing', statusMessage: 'Aplicando correções de balanço e exposição...', progress: 84
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
      run.signal.throwIfAborted()
      const masks=selectMasksForAutomaticEdit(photo.userAdjustments,analysis,settings.autoSelectiveMasks)
      const adjustmentsToApply = settings.analysisOnlyMode ? photo.userAdjustments : {...analysis.recommended_edit,masks}
      updatePhoto(photo.id, { statusMessage: 'Renderizando nitidez e curvas fotográficas...', progress: 94 })
      const editedUrl = ImageEditingService.generatePreviewUrl(img, adjustmentsToApply, 800)
      run.signal.throwIfAborted()

      const updatedItem: PhotoItem = {
        ...photo,
        analysis,
        userAdjustments: adjustmentsToApply,
        editedUrl,
        isOnlyAnalyzed: settings.analysisOnlyMode,
        manualEdited: false, lastUpdated: undefined,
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
    for (const photo of processed) {
      if (run.signal.aborted) break
      const analysis = plan.get(photo.id)
      if (!analysis) continue
      try {
        const userAdjustments = photo.isOnlyAnalyzed ? photo.userAdjustments : {...analysis.recommended_edit,masks:photo.userAdjustments.masks}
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
    if (activeRunRef.current || savingRef.current) return
    const pendingPhotos = photos.filter((p) =>
      ids ? ids.includes(p.id) && p.status !== 'analyzing' && p.status !== 'editing' : p.status === 'waiting' || p.status === 'error')
    if (pendingPhotos.length === 0) return
    if(pendingPhotos.some(p=>p.manualEdited)&&!confirm('A análise automática substituirá os ajustes manuais das fotos pendentes selecionadas. Deseja continuar?'))return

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
      resetTimeline()
      const maxConcurrency = Math.max(1, Math.min(3, settings.maxConcurrency || 2))
      let currentIndex = 0
      const processed: PhotoItem[] = []
      const runWorker = async () => {
        while (currentIndex < pendingPhotos.length && !run.signal.aborted) {
          const item = pendingPhotos[currentIndex++]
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
    setSaveAfterRun(true)
  }

  const handleRetryPhoto = (photoId: string) => handleStartProcessing([photoId])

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
    setSelection(prev=>toggleSelection(prev,[photoId],false))
    const removed=photos.find(p=>p.id===photoId)
    if(removed)URL.revokeObjectURL(removed.originalUrl)
    const remaining=photos.filter(p=>p.id!==photoId)
    setPhotos(prev=>prev.filter(p=>p.id!==photoId))
    if(selectedPhoto?.id===photoId)setSelectedPhoto(remaining[0]??null)
  }

  const handleClearBatch = () => {
    if (activeRunRef.current||savingRef.current) return
    if (confirm('Deseja realmente remover todas as fotos deste lote?')) {
      photos.forEach((p) => URL.revokeObjectURL(p.originalUrl))
      setSaveAfterRun(false)
      resetWorkspace()
      sessionId.current='batch_'+crypto.randomUUID()
      setPhotos([])
      setSelectedPhoto(null)
      setViewMode('studio')
    }
  }

  // Remove duplicate photos keeping the best photo in each group
  const handleRemoveDuplicates = (photoIdsToRemove: string[]) => {
    if (activeRunRef.current) return
    if (photoIdsToRemove.length === 0) return
    setSelection(prev=>toggleSelection(prev,photoIdsToRemove,false))

    const ids=new Set(photoIdsToRemove)
    photos.filter(p=>ids.has(p.id)).forEach(p=>URL.revokeObjectURL(p.originalUrl))
    const remaining=photos.filter(p=>!ids.has(p.id))
    setPhotos(prev=>prev.filter(p=>!ids.has(p.id)))
    if(selectedPhoto&&ids.has(selectedPhoto.id))setSelectedPhoto(remaining[0]??null)

    setToastMessage(
      `${photoIdsToRemove.length} ${
        photoIdsToRemove.length === 1 ? 'foto duplicada removida' : 'fotos duplicadas removidas'
      }. As melhores fotos foram mantidas com sucesso!`
    )
    setTimeout(() => setToastMessage(null), 4500)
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
        // Skip obsolete work before the expensive color pipeline, too.
        if(!latestPhotos.current.some(p=>p.id===photo.id&&p.originalUrl===photo.originalUrl&&p.userAdjustments===adjustments))return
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

  // Every transaction changes only the requested photo IDs; originals remain untouched.
  const publishTransaction=(tx:EditTransaction,direction:'undo'|'redo')=>{
    const next=applyEditTransaction(latestPhotos.current,tx,direction)
    latestPhotos.current=next
    setPhotos(prev=>applyEditTransaction(prev,tx,direction))
    for(const change of tx.changes){const p=next.find(p=>p.id===change.id);if(p)queuePreview(p,p.userAdjustments)}
  }
  const commitEdit=(tx:EditTransaction)=>{
    if(!tx.changes.length||activeRunRef.current)return
    timelineRef.current=pushEdit(timelineRef.current,tx);setTimeline(timelineRef.current)
    publishTransaction(tx,'redo')
  }
  const handleUpdatePhotoAdjustments=(id:string,newAdjustments:PhotoAdjustments,newAnalysis?:AIAnalysisResult,mergeKey?:string)=>{
    const photo=latestPhotos.current.find(p=>p.id===id)
    if(!photo||activeRunRef.current)return
    const change=manualChange(photo,newAdjustments,newAnalysis)
    if(change)commitEdit({changes:[change],label:newAnalysis?'Reanálise':'Ajuste',at:Date.now(),mergeKey})
  }
  const handleSyncAdjustments=(source:PhotoItem,ids:string[],groups:AdjustmentGroup[])=>{
    if(activeRunRef.current||!groups.length)return
    const changes=resolveScope(latestPhotos.current,ids).filter(p=>p.id!==source.id).flatMap(p=>{
      const change=manualChange(p,mergeAdjustmentGroups(source.userAdjustments,p.userAdjustments,groups))
      return change?[change]:[]
    })
    commitEdit({changes,label:'Sincronização de ajustes',at:Date.now()})
    notify(changes.length?`Ajustes sincronizados em ${changes.length} foto(s).`:'As fotos já tinham esses ajustes.')
  }
  const handleApplyColorPreset=(preset:ColorPreset,ids:string[])=>{
    if(activeRunRef.current||!ids.length)return
    const changes=resolveScope(latestPhotos.current,ids).flatMap(p=>{
      const change=manualChange(p,applyColorPreset(preset,p.userAdjustments))
      return change?[change]:[]
    })
    commitEdit({changes,label:'Preset: '+preset.name,at:Date.now()})
    notify(changes.length?`Preset aplicado em ${changes.length} foto(s).`:'As fotos já tinham esse estilo.')
  }
  const moveTimeline=(direction:'undo'|'redo')=>{
    if(activeRunRef.current)return
    const step=stepTimeline(timelineRef.current,direction)
    if(!step.transaction)return
    timelineRef.current=step.timeline;setTimeline(step.timeline)
    publishTransaction(step.transaction,direction)
  }
  const handleOpenExport=(ids?:string[])=>{
    if(activeRunRef.current||!resolveScope(photos,ids).some(isReady))return
    setExportScope(ids);setIsExportModalOpen(true)
  }
  const handleExportSinglePhoto=(photo:PhotoItem)=>{
    if(!activeRunRef.current&&isReady(photo))void ExportService.exportSinglePhoto(photo,settings).catch(()=>notify('Não foi possível exportar esta foto.'))
  }
  const handleReview=(ids:string[],mark:ReviewMark)=>{
    if(activeRunRef.current)return
    const chosen=new Set(ids)
    setPhotos(prev=>prev.map(p=>chosen.has(p.id)?{...p,reviewMark:mark}:p))
  }
  const handleSelectHistoryBatch=(batch:BatchSession)=>{
    if(activeRunRef.current||savingRef.current)return
    if(!batch.photos.length||batch.photos.some(p=>!(p.file instanceof Blob))){notify('Originais indisponíveis nesta sessão antiga. Importe novamente os arquivos originais.');return}
    if(photos.length&&!confirm('Abrir esta sessão substituirá o lote atual na tela. Continue somente se já salvou os ajustes desejados.'))return
    setSaveAfterRun(false)
    photos.forEach(p=>URL.revokeObjectURL(p.originalUrl))
    const restored=batch.photos.map(p=>({...p,originalUrl:URL.createObjectURL(p.file),editedUrl:undefined}))
    resetWorkspace();sessionId.current=batch.id;setPhotos(restored);setSelectedPhoto(restored[0]);setViewMode('studio');setIsHistoryOpen(false)
    restored.filter(isReady).forEach(p=>queuePreview(p,p.userAdjustments))
  }
  const workspaceActions:WorkspaceActions={
    photos,selection,isProcessing,settings,isSaving,
    onToggleSelection:(ids,checked)=>setSelection(prev=>toggleSelection(prev,ids,checked)),
    onClearSelection:()=>setSelection(new Set()),onReview:handleReview,
    onStartProcessing:ids=>void handleStartProcessing(ids),onCancelProcessing:handleCancelProcessing,
    onOpenExport:handleOpenExport,onOpenAnalysisSettings:()=>{if(!activeRunRef.current){setSettingsTab('style');setIsSettingsOpen(true)}},
    onAddMorePhotos:handleFilesSelected,onOpenDuplicateModal:()=>setIsDuplicateModalOpen(true),
    onSaveSession:()=>void saveSession(photos),onClearBatch:handleClearBatch
  }

  return (
    <div className="h-dvh overflow-hidden flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] transition-colors duration-200">
      {/* Top Header */}
      <Header
        settings={settings}
        connectionStatus={connectionStatus}
        isProcessing={isProcessing}
        onOpenSettings={() => { if(activeRunRef.current)return; setSettingsTab('api'); setIsSettingsOpen(true) }}
        onOpenHistory={() => {if(!activeRunRef.current&&!savingRef.current)setIsHistoryOpen(true)}}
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
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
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
          <StudioEditor {...workspaceActions}
            selectedPhoto={selectedPhoto || photos[0]}
            onSelectPhoto={setSelectedPhoto}
            onUpdatePhotoAdjustments={handleUpdatePhotoAdjustments}
            onSyncAdjustments={handleSyncAdjustments}
            onApplyColorPreset={handleApplyColorPreset}
            onReanalyze={handleReanalyze}
            onExportSinglePhoto={handleExportSinglePhoto}
            onRemovePhoto={handleRemovePhoto}
            onRetryPhoto={handleRetryPhoto}
            onUndo={()=>moveTimeline('undo')} onRedo={()=>moveTimeline('redo')}
            canUndo={timeline.undo.length>0} canRedo={timeline.redo.length>0}
            keyboardEnabled={!isSettingsOpen&&!isHistoryOpen&&!isExportModalOpen&&!isDuplicateModalOpen&&!fallbackRequest}
          />
        ) : (
          <BatchView {...workspaceActions} filter={filter} onFilterChange={setFilter}
            onSelectPhoto={photo=>{setSelectedPhoto(photo);setViewMode('studio')}}
            onRetryPhoto={handleRetryPhoto} onRemovePhoto={handleRemovePhoto} onExportSinglePhoto={handleExportSinglePhoto}
          />
        )}
      </main>

      {isExportModalOpen&&<ExportModal
        isOpen={true}
        onClose={()=>setIsExportModalOpen(false)}
        photos={resolveScope(photos,exportScope)}
        scopeLabel={exportScope?'Seleção':'Lote'}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
      />}

      {/* Duplicate & Burst Detection Modal (Keeps the best photo) */}
      <DuplicateDetectionModal
        isOpen={isDuplicateModalOpen}
        onClose={() => setIsDuplicateModalOpen(false)}
        photos={photos}
        onRemoveDuplicates={handleRemoveDuplicates}
      />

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
        onSelectBatch={handleSelectHistoryBatch}
        onClearHistory={async()=>{if(confirm('Apagar todas as sessões salvas neste navegador? Os arquivos do computador não serão alterados.')){await StorageService.clearHistory();setHistory([])}}}
      />

      {fallbackRequest && (
        <GeminiFallbackDialog request={fallbackRequest} onDecision={resolveFallback} />
      )}

      {/* Toast Notification Alert */}
      {toastMessage && (
        <div role="status" className="fixed bottom-6 right-6 z-60 max-w-md p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[#00509E] text-[var(--text-primary)] shadow-2xl shadow-[#00509E]/30 flex items-center gap-3 animate-fade-in">
          
          <p className="text-xs font-semibold leading-relaxed">
            {toastMessage}
          </p>
        </div>
      )}
    </div>
  )
}

export default App
