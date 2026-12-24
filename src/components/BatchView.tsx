import React, { useState } from 'react'
import { 
  Sparkles, 
  Play, 
  Pause, 
  Download, 
  RotateCw, 
  Eye, 
  UploadCloud, 
  AlertCircle, 
  CheckCircle2, 
  Sliders, 
  Layers, 
  Trash2,
  Cpu,
  Loader2,
  X
} from 'lucide-react'
import { PhotoItem, AppSettings, ProcessingStatus } from '../types/photo'
import { getPhotoProfile } from '../../shared/photoProfiles.js'
import { PhotoCard } from './PhotoCard'
import { formatBytes } from '../utils/formatters'
import { ExportProgress, ExportService } from '../services/exportService'
import { Grid3X3, LayoutGrid, Maximize2 } from 'lucide-react'

interface BatchViewProps {
  photos: PhotoItem[]
  isProcessing: boolean
  isExporting: boolean
  exportProgress: ExportProgress | null
  currentProcessingPhoto: PhotoItem | null
  settings: AppSettings
  onOpenAnalysisSettings: () => void
  onStartProcessing: () => void
  onCancelProcessing: () => void
  onExportBatch: () => void
  onOpenExportModal?: () => void
  onSwitchToStudioView?: () => void
  onClearBatch: () => void
  onSelectPhoto: (photo: PhotoItem) => void
  onRetryPhoto: (photoId: string) => void
  onRetryFailedPhotos: () => void
  onRemovePhoto: (photoId: string) => void
  onAddMorePhotos: (files: File[]) => void
  onGenerateTestBatch?: (count: number) => void
  onOpenDuplicateModal?: () => void
  onLoadDuplicateSamples?: () => void
}

export const BatchView: React.FC<BatchViewProps> = ({
  photos,
  isProcessing,
  isExporting,
  exportProgress,
  currentProcessingPhoto,
  settings,
  onOpenAnalysisSettings,
  onStartProcessing,
  onCancelProcessing,
  onExportBatch,
  onOpenExportModal,
  onSwitchToStudioView,
  onClearBatch,
  onSelectPhoto,
  onRetryPhoto,
  onRetryFailedPhotos,
  onRemovePhoto,
  onAddMorePhotos,
  onGenerateTestBatch,
  onOpenDuplicateModal,
  onLoadDuplicateSamples
}) => {
  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [isComparingAfter, setIsComparingAfter] = useState(true)
  const [gridDensity, setGridDensity] = useState<'compact' | 'normal' | 'large'>('normal')
  const [isFailureReportOpen, setIsFailureReportOpen] = useState(false)

  const totalPhotos = photos.length
  const completedPhotos = photos.filter((p) => p.status === 'completed').length
  const errorPhotos = photos.filter((p) => p.status === 'error').length
  const waitingPhotos = photos.filter((p) => p.status === 'waiting').length
  const inProgressPhotos = photos.filter((p) => p.status === 'analyzing' || p.status === 'editing').length
  const totalBytes = photos.reduce((acc, p) => acc + p.fileSize, 0)

  // Real continuous weighted progress summing active progress of each photo
  const totalProgressSum = photos.reduce((acc, p) => {
    if (p.status === 'completed' || p.status === 'error') return acc + 100
    return acc + (p.progress || 0)
  }, 0)
  const progressPercent = totalPhotos > 0 ? Math.min(100, Math.round(totalProgressSum / totalPhotos)) : 0

  const filteredPhotos = photos.filter((p) => {
    if (filterStatus === 'all') return true
    if (filterStatus === 'waiting') return p.status === 'waiting'
    if (filterStatus === 'in_progress') return p.status === 'analyzing' || p.status === 'editing'
    if (filterStatus === 'completed') return p.status === 'completed'
    if (filterStatus === 'error') return p.status === 'error'
    return true
  })

  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const handleAddFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddMorePhotos(Array.from(e.target.files))
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 animate-fade-in">
      {/* Hidden file input for adding more photos */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleAddFiles}
      />

      {/* Batch Control Card */}
      <div className="p-6 rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-color)] shadow-xl space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase font-extrabold tracking-widest text-[#FFC72C]">
                Lote de Edição
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--border-color)]"></span>
              <button type="button" onClick={onOpenAnalysisSettings} disabled={isProcessing} className="text-xs font-semibold text-[var(--text-primary)] hover:underline disabled:opacity-50">
                {getPhotoProfile(settings.styleProfile).name} · {settings.autoEditStrength}% {settings.analysisOnlyMode ? '· Somente análise' : ''} <span aria-hidden>⚙</span>
              </button>
            </div>
            <h2 className="text-2xl font-black text-[var(--text-primary)] mt-1">
              {totalPhotos} {totalPhotos === 1 ? 'fotografia selecionada' : 'fotografias selecionadas'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Tamanho total: <span className="font-semibold text-[var(--text-primary)]">{formatBytes(totalBytes)}</span> • 
              Análise individual por IA para cada imagem
            </p>
          </div>

          {/* Primary Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            {onSwitchToStudioView && (
              <button
                onClick={onSwitchToStudioView}
                className="px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-[#00509E] hover:text-white border border-[var(--border-color)] text-xs font-bold text-[var(--text-primary)] transition-all flex items-center gap-2 shadow-sm"
                title="Abrir a tela principal de edição detalhada (Modo Studio)"
              >
                <Sliders className="w-4 h-4 text-[#FFC72C]" />
                <span>Modo Studio (Foco na Foto)</span>
              </button>
            )}

            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isProcessing}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--color-gray-border)] border border-[var(--border-color)] text-xs font-bold text-[var(--text-primary)] transition-all flex items-center gap-2 disabled:opacity-50"
            >
              <UploadCloud className="w-4 h-4 text-[#FFC72C]" />
              <span>Adicionar Mais Fotos</span>
            </button>

            {/* Detect & Remove Duplicates (keeping the best photo) */}
            {onOpenDuplicateModal && (
              <button
                type="button"
                onClick={onOpenDuplicateModal}
                disabled={isProcessing || photos.length < 2}
                className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-[#00509E] hover:text-white border border-[var(--border-color)] text-xs font-bold text-[var(--text-primary)] transition-all flex items-center gap-2 disabled:opacity-40 shadow-sm"
                title="Detectar e remover fotos duplicadas e em rajada mantendo a melhor foto"
              >
                <Layers className="w-4 h-4 text-[#FFC72C]" />
                <span>Remover Duplicadas</span>
              </button>
            )}

            {/* Test Batch Generator Quick Buttons (Fase 3 & Duplicadas) */}
            <div className="hidden sm:flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-color)] text-xs">
              <span className="text-[10px] text-[var(--text-muted)] px-1.5 font-bold uppercase tracking-wider">Testar:</span>
              {onGenerateTestBatch && (
                <>
                  <button
                    type="button"
                    onClick={() => onGenerateTestBatch(4)}
                    disabled={isProcessing}
                    className="px-2 py-1 rounded-lg text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-all"
                    title="Carregar 4 fotos de teste (Pequeno)"
                  >
                    4 fotos
                  </button>
                  <button
                    type="button"
                    onClick={() => onGenerateTestBatch(12)}
                    disabled={isProcessing}
                    className="px-2 py-1 rounded-lg text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-all"
                    title="Carregar 12 fotos de teste (Médio)"
                  >
                    12 fotos
                  </button>
                </>
              )}
              {onLoadDuplicateSamples && (
                <button
                  type="button"
                  onClick={onLoadDuplicateSamples}
                  disabled={isProcessing}
                  className="px-2 py-1 rounded-lg text-[11px] font-bold text-[#FFC72C] hover:bg-[#FFC72C]/15 transition-all border border-[#FFC72C]/30 flex items-center gap-1"
                  title="Carregar fotos de teste com duplicadas idênticas e rajadas com variações de foco"
                >
                  <Sparkles className="w-3 h-3 text-[#FFC72C]" />
                  <span>Testar Duplicadas</span>
                </button>
              )}
            </div>

            {isProcessing ? (
              <button
                onClick={onCancelProcessing}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-all flex items-center gap-2 shadow-lg shadow-rose-900/30"
              >
                <Pause className="w-4 h-4" />
                <span>Pausar / Cancelar</span>
              </button>
            ) : (
              <button
                onClick={onStartProcessing}
                disabled={waitingPhotos === 0 && errorPhotos === 0}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#00509E] to-[#1A6DC2] hover:from-[#003F7E] hover:to-[#00509E] text-white text-xs font-bold shadow-xl shadow-[#00509E]/30 transition-all flex items-center gap-2 disabled:opacity-40"
              >
                {completedPhotos > 0 && waitingPhotos > 0 ? (
                  <>
                    <Play className="w-4 h-4 text-[#FFC72C] fill-[#FFC72C]" />
                    <span>RETOMAR LOTE ({waitingPhotos} RESTANTES)</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-[#FFC72C]" />
                    <span>{completedPhotos > 0 ? 'ANALISAR RESTANTES' : 'ANALISAR E EDITAR LOTE'}</span>
                  </>
                )}
              </button>
            )}

            <button
              onClick={() => {
                if (onOpenExportModal) {
                  onOpenExportModal()
                } else {
                  onExportBatch()
                }
              }}
              disabled={completedPhotos === 0 || isProcessing || isExporting}
              className="px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-[#00509E] hover:text-white border border-[var(--border-color)] text-xs font-bold text-[var(--text-primary)] transition-all flex items-center gap-2 disabled:opacity-40 shadow-sm"
              title="Exportar todas as fotos editadas em um arquivo ZIP"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#FFC72C]" />
                  <span>Gerando ZIP ({exportProgress?.percentage || 0}%)...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 text-[#FFC72C]" />
                  <span>Exportar Lote (ZIP)</span>
                </>
              )}
            </button>

            <button
              onClick={onClearBatch}
              disabled={isProcessing}
              className="p-2.5 rounded-xl text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10 border border-[var(--border-color)] transition-colors"
              title="Descartar lote atual"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Section 29: Processing Progress Dashboard */}
        {isProcessing && (
          <div className="p-4 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-color)] space-y-3 animate-fade-in">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#FFC72C] animate-spin" />
                <span className="font-bold text-[var(--text-primary)]">
                  Processando suas fotos...
                </span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {completedPhotos} / {totalPhotos} fotos processadas
                </span>
              </div>
              <span className="font-bold text-[#FFC72C] font-mono text-sm">
                {progressPercent}%
              </span>
            </div>

            {/* Visual Progress Bar */}
            <div className="w-full h-2.5 bg-[var(--bg-elevated)] rounded-full overflow-hidden p-0.5 border border-[var(--border-color)]">
              <div
                className="h-full bg-gradient-to-r from-[#00509E] via-[#1A6DC2] to-[#FFC72C] rounded-full transition-all duration-150"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {/* Current Active Photo Details */}
            {currentProcessingPhoto && (
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-1">
                <div className="flex items-center gap-2 truncate">
                  <span className="font-medium text-[var(--text-muted)]">Foto atual:</span>
                  <span className="font-bold text-[var(--text-primary)] truncate max-w-xs">
                    {currentProcessingPhoto.filename}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2 py-0.5 rounded-md bg-[#00509E]/20 text-[#1A6DC2] font-semibold text-[11px] border border-[#00509E]/30">
                    {currentProcessingPhoto.statusMessage || 'Analisando iluminação com Gemini...'}
                  </span>
                  <span className="font-mono font-bold text-[#FFC72C] text-xs">
                    {currentProcessingPhoto.progress}%
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Error Notification Alert with Failure Report Button */}
        {errorPhotos > 0 && !isProcessing && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-rose-400 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorPhotos} {errorPhotos === 1 ? 'foto apresentou falha na análise.' : 'fotos apresentaram falha na análise.'}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsFailureReportOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--color-gray-border)] border border-[var(--border-color)] text-[var(--text-primary)] font-bold transition-all shadow-sm"
              >
                Ver Relatório de Falhas ({errorPhotos})
              </button>
              <button
                onClick={onRetryFailedPhotos}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition-all flex items-center gap-1.5 shadow-sm"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Tentar todas novamente</span>
              </button>
            </div>
          </div>
        )}

        {/* Filter, Compare and Grid Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-color)]/60 text-xs">
          {/* Status Filter Chips (Requirement 5) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setFilterStatus('all')}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-all ${
                filterStatus === 'all'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-color)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Todas ({totalPhotos})
            </button>
            <button
              onClick={() => setFilterStatus('waiting')}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-all ${
                filterStatus === 'waiting'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-color)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Na fila ({waitingPhotos})
            </button>
            {inProgressPhotos > 0 && (
              <button
                onClick={() => setFilterStatus('in_progress')}
                className={`px-3 py-1.5 rounded-xl font-semibold transition-all ${
                  filterStatus === 'in_progress'
                    ? 'bg-[#00509E]/25 text-[#1A6DC2] border border-[#00509E]/40 shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[#1A6DC2]'
                }`}
              >
                Processando ({inProgressPhotos})
              </button>
            )}
            <button
              onClick={() => setFilterStatus('completed')}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-all ${
                filterStatus === 'completed'
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-emerald-400'
              }`}
            >
              Concluídas ({completedPhotos})
            </button>
            {errorPhotos > 0 && (
              <button
                onClick={() => setFilterStatus('error')}
                className={`px-3 py-1.5 rounded-xl font-semibold transition-all ${
                  filterStatus === 'error'
                    ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30 shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-rose-400'
                }`}
              >
                Falhou ({errorPhotos})
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {/* Grid Density Selector */}
            <div className="hidden sm:flex items-center p-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-color)] gap-1">
              <button
                onClick={() => setGridDensity('compact')}
                className={`p-1.5 rounded-lg transition-all ${gridDensity === 'compact' ? 'bg-[#00509E] text-white shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
                title="Grade Compacta (mais fotos)"
              >
                <Grid3X3 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setGridDensity('normal')}
                className={`p-1.5 rounded-lg transition-all ${gridDensity === 'normal' ? 'bg-[#00509E] text-white shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
                title="Grade Padrão"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setGridDensity('large')}
                className={`p-1.5 rounded-lg transition-all ${gridDensity === 'large' ? 'bg-[#00509E] text-white shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
                title="Grade Ampla (foco em detalhes)"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Batch Compare Switch (Section 31) */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsComparingAfter(!isComparingAfter)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all shadow-sm ${
                  isComparingAfter 
                    ? 'bg-[var(--bg-elevated)] border-[var(--border-color)] text-[var(--text-primary)] hover:border-[#1A6DC2]'
                    : 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-black'
                }`}
              >
                <Eye className="w-3.5 h-3.5 text-[#FFC72C]" />
                <span>{isComparingAfter ? 'Visão: EDITADAS' : 'Visão: ORIGINAIS'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Photos Grid with Dynamic Density */}
      <div className={
        gridDensity === 'compact'
          ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5'
          : gridDensity === 'large'
          ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6'
          : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5'
      }>
        {filteredPhotos.map((photo) => (
          <PhotoCard
            key={photo.id}
            photo={photo}
            isBatchComparingAfter={isComparingAfter}
            onSelect={onSelectPhoto}
            onRetry={onRetryPhoto}
            onRemove={onRemovePhoto}
            onExportSingle={(p) => { if (!isProcessing) void ExportService.exportSinglePhoto(p, settings) }}
          />
        ))}
      </div>

      {/* Failure Report Modal (Fase 3: Relatórios de falhas por foto) */}
      {isFailureReportOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
          onClick={() => setIsFailureReportOpen(false)}
        >
          <div 
            className="w-full max-w-xl bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-color)] bg-[var(--bg-subtle)]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">Relatório de Falhas do Lote</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {errorPhotos} {errorPhotos === 1 ? 'fotografia com falha de processamento' : 'fotografias com falha de processamento'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsFailureReportOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-3 flex-1">
              {photos.filter((p) => p.status === 'error').map((p) => (
                <div 
                  key={p.id}
                  className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-rose-500/25 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 truncate">
                    <div className="w-10 h-10 rounded-lg overflow-hidden bg-black shrink-0 border border-[var(--border-color)]">
                      <img src={p.originalUrl} alt={p.filename} className="w-full h-full object-cover" />
                    </div>
                    <div className="truncate">
                      <h4 className="font-bold text-[var(--text-primary)] truncate">{p.filename}</h4>
                      <p className="text-[11px] text-rose-400 font-medium truncate mt-0.5">
                        {p.errorMessage || 'Falha temporária na análise Gemini'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => {
                        onRetryPhoto(p.id)
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition-all flex items-center gap-1 shadow-sm"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>Re-tentar</span>
                    </button>
                    <button
                      onClick={() => onRemovePhoto(p.id)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10"
                      title="Remover foto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="px-6 py-4 border-t border-[var(--border-color)] bg-[var(--bg-subtle)] flex items-center justify-between">
              <button
                onClick={() => setIsFailureReportOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Fechar
              </button>
              <button
                onClick={() => {
                  setIsFailureReportOpen(false)
                  onRetryFailedPhotos()
                }}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#00509E] to-[#1A6DC2] hover:from-[#003F7E] text-white text-xs font-bold flex items-center gap-1.5 shadow-md"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#FFC72C]" />
                <span>Tentar Todas Novamente</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
