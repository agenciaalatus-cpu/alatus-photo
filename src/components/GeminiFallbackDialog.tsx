import { useEffect, useRef } from 'react'
import { AlertTriangle, Cpu, Pause } from 'lucide-react'
import type { FallbackRequest } from '../services/geminiRun'

export function GeminiFallbackDialog({ request, onDecision }: {
  request: FallbackRequest
  onDecision: (accepted: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return () => { if (element?.open) element.close() }
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="gemini-fallback-title"
      aria-describedby="gemini-fallback-reason"
      onCancel={(event) => { event.preventDefault(); onDecision(false) }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-amber-500/40 bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl p-0 backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      <div className="p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-amber-500/15 text-amber-500">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h2 id="gemini-fallback-title" className="text-lg font-bold">Gemini indisponível</h2>
            <p className="text-xs text-[var(--text-secondary)]">{request.stage === 'preflight' ? 'Teste inicial de conexão falhou' : 'Falha durante a análise'}</p>
          </div>
        </div>
        <div id="gemini-fallback-reason" className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-color)] p-4 text-sm">
          {request.reason}
        </div>
        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          Deseja continuar com o motor heurístico local, sem Gemini? A autorização vale somente para este processamento. Fotos já concluídas serão preservadas.
        </p>
        <div className="flex flex-col gap-2">
          <button type="button" onClick={() => onDecision(true)} className="flex items-center justify-center gap-2 w-full rounded-xl bg-[#00509E] hover:bg-[#003F7E] text-white px-4 py-3 text-sm font-bold">
            <Cpu className="w-4 h-4" /> Continuar com motor heurístico
          </button>
          <button type="button" autoFocus onClick={() => onDecision(false)} className="flex items-center justify-center gap-2 w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-subtle)] px-4 py-3 text-sm font-semibold">
            <Pause className="w-4 h-4" /> Pausar e tentar depois
          </button>
        </div>
      </div>
    </dialog>
  )
}
