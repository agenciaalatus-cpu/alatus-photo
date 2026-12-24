import React from 'react'
import { Settings, History, Sun, Moon } from 'lucide-react'
import type { RunStatus } from '../services/geminiRun'
import { AppSettings } from '../types/photo'
import { AlatusLogo } from './AlatusLogo'

interface HeaderProps {
  settings: AppSettings
  connectionStatus: RunStatus | null
  isProcessing: boolean
  onOpenSettings: () => void
  onOpenHistory: () => void
  onToggleTheme: () => void
  historyCount: number
  hasPhotos?: boolean
  viewMode?: 'studio' | 'grid'
  onToggleViewMode?: () => void
}

export const Header: React.FC<HeaderProps> = ({
  settings,
  connectionStatus,
  isProcessing,
  onOpenSettings,
  onOpenHistory,
  onToggleTheme,
  historyCount,
  hasPhotos = false,
  viewMode = 'studio',
  onToggleViewMode
}) => {
  const isDark = settings.theme === 'dark'
  const phase = connectionStatus?.phase
  const statusText = phase === 'checking' ? 'Testando Gemini…'
    : phase === 'gemini' ? (isProcessing ? 'Gemini: teste aprovado' : 'Último teste Gemini: OK')
    : phase === 'awaiting' ? 'Gemini: aguardando decisão'
    : phase === 'local' ? (isProcessing ? 'Motor local autorizado' : 'Último processamento: motor local')
    : phase === 'stopped' ? 'Processamento pausado'
    : 'Gemini: não testado'
  const statusColor = phase === 'gemini' ? 'bg-emerald-500'
    : phase === 'checking' ? 'bg-sky-400 animate-pulse'
    : phase === 'local' || phase === 'awaiting' || phase === 'stopped' ? 'bg-amber-500'
    : 'bg-gray-400'

  return (
    <header className="shrink-0 z-40 w-full border-b border-[var(--border-color)] bg-[var(--bg-app)]/90 backdrop-blur-xl px-3 sm:px-5 py-2 transition-all shadow-sm">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        {/* Brand / Logo */}
        <div className="flex flex-wrap items-center gap-2">
          <AlatusLogo size="md" showText={true} showSubtitle={!hasPhotos} />

          {/* View mode toggle button if photos are loaded */}
          {hasPhotos && onToggleViewMode && (
            <div className="flex items-center p-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-color)] text-xs">
              <button
                type="button"
                onClick={()=>{if(viewMode!=='studio')onToggleViewMode()}}
                className={`px-3 py-1 rounded-lg font-bold transition-all ${
                  viewMode === 'studio'
                    ? 'bg-[#00509E] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Studio
              </button>
              <button
                type="button"
                onClick={()=>{if(viewMode!=='grid')onToggleViewMode()}}
                className={`px-3 py-1 rounded-lg font-bold transition-all ${
                  viewMode === 'grid'
                    ? 'bg-[#00509E] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Grade
              </button>
            </div>
          )}
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={onOpenSettings}
            className="hidden sm:flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)] transition-all text-[var(--text-primary)]"
            title={connectionStatus?.reason || (connectionStatus?.check ? [statusText,connectionStatus.check.model,(connectionStatus.check.latencyMs/1000).toFixed(1)+' s'].filter(Boolean).join(' · ') : statusText)}
          >
            <span className={`w-2 h-2 rounded-full ${statusColor}`} />
            <span role="status">{statusText}</span>
          </button>

          {/* Theme Toggle */}
          <button
            onClick={onToggleTheme}
            className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border border-[var(--border-color)] transition-all hover:scale-105 active:scale-95 shadow-sm"
            aria-label="Alternar tema"
            title={isDark ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
          >
            {isDark ? <Sun className="w-4 h-4 text-[#FFC72C] transition-transform duration-300 hover:rotate-45" /> : <Moon className="w-4 h-4 text-[#1A6DC2] transition-transform duration-300 hover:-rotate-12" />}
          </button>

          {/* History Button */}
          <button
            onClick={onOpenHistory}
            disabled={isProcessing}
            aria-label="Histórico de lotes"
            className="relative flex items-center gap-2 text-xs font-semibold px-3 py-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border border-[var(--border-color)] transition-all hover:scale-[1.02] active:scale-95 shadow-sm"
            title="Histórico de lotes"
          >
            <History className="w-4 h-4 text-[#1A6DC2]" />
            <span className="hidden md:inline font-medium">Histórico</span>
            {historyCount > 0 && (
              <span className="min-w-4 h-4 px-1 rounded-full bg-[#00509E] text-white text-[10px] flex items-center justify-center font-bold shadow-[0_0_8px_rgba(0,80,158,0.5)]">
                {historyCount}
              </span>
            )}
          </button>

          {/* Settings Button */}
          <button
            onClick={onOpenSettings}
            disabled={isProcessing}
            aria-label="Configurações"
            className="flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--color-primary)] hover:text-white text-[var(--text-primary)] border border-[var(--border-color)] hover:border-[var(--color-primary-light)] transition-all shadow-sm group hover:scale-[1.02] active:scale-95"
          >
            <Settings className="w-4 h-4 text-[#FFC72C] group-hover:rotate-90 transition-transform duration-300" />
            <span className="hidden md:inline font-medium">Configurações</span>
          </button>
        </div>
      </div>
      <div role="status" className="sm:hidden flex items-center gap-2 pt-2 text-xs font-medium text-[var(--text-secondary)]">
        <span className={`w-2 h-2 rounded-full ${statusColor}`} />
        {statusText}
      </div>
    </header>
  )
}
