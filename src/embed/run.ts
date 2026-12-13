import type { ConsoleLine, Phase } from '../runtime/runner'
import type { ProgramApi } from '../ui/useProgram'
import type { ConsoleEntry, Outgoing } from './protocol'

/** What the reporter needs of the runner: its console and its phase. */
export interface ObservingRunner {
  readonly state: { readonly lines: readonly ConsoleLine[]; readonly phase: Phase }
  subscribe(listener: () => void): () => void
}

/** Batches stay small so that a long program cannot build one huge message. */
const MAX_LINES_PER_MESSAGE = 200
/** A traceback is the reason, not a document: the page gets its beginning. */
const MAX_ERROR_CHARS = 4000

/** For a program that did not start and the editor gave no reason (it is starting already, or no start file was chosen). */
const NOT_STARTED = 'run: the program did not start (it is starting already, or no start file was chosen)'

const clip = (text: string) => (text.length > MAX_ERROR_CHARS ? `${text.slice(0, MAX_ERROR_CHARS)}…` : text)

/**
 * Carries a program to the embedding page: `run-started` once it really runs, the console lines as they come, and
 * `run-finished` with how it ended. The console is followed by line id, not by position — the runner drops old lines
 * past its limit, and only the ids stay comparable.
 */
export class RunReporter {
  private lastLineId = 0
  private running = false
  private pending: ConsoleEntry[] = []
  private flushQueued = false

  constructor(
    private runner: ObservingRunner,
    private send: (message: Outgoing) => void,
    /** The editor's run/stop; null while no project is open. */
    private handle: () => ProgramApi | null,
  ) {}

  /** Forwards the console from now on (what is already there was sent before the page asked). Returns the unsubscribe. */
  watch(): () => void {
    const lines = this.runner.state.lines
    this.lastLineId = lines.at(-1)?.id ?? this.lastLineId
    return this.runner.subscribe(() => this.forward())
  }

  /**
   * Collects what is new and sends it once per turn: a program that prints in a loop changes the state per line, and
   * the page should not get a message per line.
   */
  private forward(): void {
    const lines = this.runner.state.lines.filter((line) => line.id > this.lastLineId)
    if (lines.length === 0) return
    this.lastLineId = lines.at(-1)?.id ?? this.lastLineId
    for (const { kind, text, count } of lines) this.pending.push(count && count > 1 ? { kind, text, repeat: count } : { kind, text })
    if (this.flushQueued) return
    this.flushQueued = true
    queueMicrotask(() => {
      this.flushQueued = false
      this.flush()
    })
  }

  private flush(): void {
    while (this.pending.length > 0) {
      this.send({ type: 'console', lines: this.pending.splice(0, MAX_LINES_PER_MESSAGE) })
    }
  }

  /**
   * Starts a program for the page. The promise resolves when the program ended — the page is not blocked by that:
   * it can send `stop` meanwhile, which is why the caller must not await this inside the message queue.
   */
  async run(id?: string): Promise<void> {
    const handle = this.handle()
    if (!handle) return this.send({ type: 'error', id, message: 'run: the editor is not ready' })
    if (this.running) return this.send({ type: 'error', id, message: 'run: a program is already running' })
    this.running = true
    const started = Date.now()
    // a program that cannot start (no start file, unsaved edits) never runs: the page gets no `run-started` then
    let announced = false
    const announce = () => {
      if (announced || this.runner.state.phase !== 'running') return
      announced = true
      this.send({ type: 'run-started', id })
    }
    const unwatch = this.runner.subscribe(announce)
    try {
      const outcome = await handle.run()
      this.flush() // the last lines before the result, so the page can rely on the console being complete
      // `notstarted` always says why (docs/embed.md): a start already under way, or a start-file choice cancelled, has no text of its own
      const error = outcome.error ?? (outcome.status === 'notstarted' ? NOT_STARTED : undefined)
      this.send({ type: 'run-finished', id, status: outcome.status, ms: Date.now() - started, ...(error ? { error: clip(error) } : {}) })
    } catch (error) {
      this.flush()
      this.send({ type: 'run-finished', id, status: 'error', error: clip(error instanceof Error ? error.message : String(error)), ms: Date.now() - started })
    } finally {
      unwatch()
      this.running = false
    }
  }

  /** Stops what this page (or a person in the editor) started; the run it belongs to ends as `stopped`. */
  async stop(id?: string): Promise<void> {
    const handle = this.handle()
    if (!handle) return this.send({ type: 'error', id, message: 'stop: the editor is not ready' })
    await handle.stop()
  }
}
