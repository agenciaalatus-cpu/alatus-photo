import { GeminiRequestError } from './geminiRequest.ts'

export type RunPhase = 'checking' | 'gemini' | 'awaiting' | 'local' | 'stopped'
export type GeminiCheck = {model?:string;latencyMs:number}
export type RunStatus = { phase: RunPhase; reason?: string; check?:GeminiCheck }
export type FallbackRequest = { reason: string; stage: 'preflight' | 'analysis' }

/** One instance per batch, retry or individual reanalysis. Consent never persists across runs. */
export class GeminiRun {
  private phase: RunPhase = 'checking'
  private decision: Promise<void> | null = null
  private readonly controller = new AbortController()
  private readonly ask: (request: FallbackRequest) => Promise<boolean>
  private readonly onStatus: (status: RunStatus) => void

  constructor(ask: (request: FallbackRequest) => Promise<boolean>, onStatus: (status: RunStatus) => void) {
    this.ask = ask
    this.onStatus = onStatus
  }

  get signal() { return this.controller.signal }
  get mode() { return this.phase }

  private setPhase(phase: RunPhase, reason?: string, check?:GeminiCheck) {
    this.phase = phase
    this.onStatus({ phase, reason, ...(check?{check}:{}) })
  }

  stop(reason?: string) {
    if (this.signal.aborted) return
    this.controller.abort()
    this.setPhase('stopped', reason)
  }

  async preflight(check: (signal: AbortSignal) => Promise<void|GeminiCheck>): Promise<void> {
    this.signal.throwIfAborted()
    this.setPhase('checking')
    try {
      const details=await check(this.signal)
      this.signal.throwIfAborted()
      this.setPhase('gemini',undefined,details||undefined)
    } catch (error) {
      this.signal.throwIfAborted()
      if (!(error instanceof GeminiRequestError)) throw error
      await this.offerLocal(error, 'preflight')
    }
    this.signal.throwIfAborted()
  }

  private async offerLocal(error: GeminiRequestError, stage: FallbackRequest['stage']) {
    this.signal.throwIfAborted()
    if (this.phase === 'local') return
    if (!this.decision) {
      this.setPhase('awaiting', error.message)
      this.decision = (async () => {
        // Abort also resolves the decision while the modal is still open.
        const accepted = await new Promise<boolean>((resolve) => {
          const onAbort = () => resolve(false)
          this.signal.addEventListener('abort', onAbort, { once: true })
          this.ask({ reason: error.message, stage }).then(resolve, () => resolve(false))
            .finally(() => this.signal.removeEventListener('abort', onAbort))
        })
        if (this.signal.aborted) return
        if (accepted) this.setPhase('local', error.message)
        else this.stop(error.message)
      })()
    }
    await this.decision
    this.signal.throwIfAborted()
  }

  async execute<T>(remote: (signal: AbortSignal) => Promise<T>, local: () => Promise<T> | T): Promise<T> {
    if (this.decision) await this.decision
    this.signal.throwIfAborted()
    if (this.phase === 'checking') throw new Error('Teste Gemini ainda não concluído.')
    if (this.phase === 'gemini') {
      try {
        const result = await remote(this.signal)
        // A concurrent failure may have opened the confirmation dialog.
        if (this.decision) await this.decision
        this.signal.throwIfAborted()
        return result
      } catch (error) {
        this.signal.throwIfAborted()
        if (!(error instanceof GeminiRequestError)) throw error
        await this.offerLocal(error, 'analysis')
      }
    }
    this.signal.throwIfAborted()
    if (this.phase !== 'local') throw new Error('Modo de análise indisponível.')
    const result = await local()
    this.signal.throwIfAborted()
    return result
  }
}
