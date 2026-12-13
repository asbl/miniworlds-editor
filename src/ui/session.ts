import type { Fs } from '../workspace'
import { exclusiveFs } from '../workspace/locked'
import { isTextPath } from '../project/search'
import type { ErrorNote } from '../runtime/explain'

/** What the session needs from the editor widget (CodeMirror in the app, a fake in tests). */
export interface Surface {
  show(path: string, text: string): void
  clear(): void
  forget(path: string): void
  reveal(line: number, column: number, length: number): void
  /** Mark the failing line of the file currently shown (null clears), with the message under it when given. */
  markError(line: number | null, note?: ErrorNote | null): void
  clearErrors(): void
}

export interface SessionState {
  open: readonly string[]
  active: string | null
  /** Paths with edits that are not yet in the file system. */
  dirty: ReadonlySet<string>
  /** Paths whose last write failed; the edits are still kept and are tried again. */
  failed: ReadonlySet<string>
}

/**
 * Open tabs, unsaved edits and autosave for one project. UI-framework free:
 * components subscribe and render `state`.
 */
export class Session {
  state: SessionState = { open: [], active: null, dirty: new Set(), failed: new Set() }
  private baseline = new Map<string, string>()
  readonly conflicts = new Set<string>()
  private latest = new Map<string, { text: string }>()
  private writes = new Map<string, Promise<unknown>>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private retryAttempts = new Map<string, number>()
  private listeners = new Set<() => void>()
  private editListeners = new Set<() => void>()

  constructor(
    readonly fs: Fs,
    private surface: Surface,
    private autosaveMs = 500,
    /** Where autosave writes to, when that differs from `fs` (a shared project: typing is already in the room). */
    private saver: Fs = fs,
    /** Delays before a failed save is tried again; afterwards only on request (banner button). */
    private retryDelays: readonly number[] = [1000, 5000, 30000],
  ) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private set(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  /** Text as the user sees it: the unsaved edit if there is one, otherwise the file. */
  async readText(path: string): Promise<string> {
    return this.latest.get(path)?.text ?? (await this.fs.read(path))
  }

  /** Pending text edits, for a backup when writing to the file system failed. */
  pendingTexts(): Record<string, string> {
    return Object.fromEntries([...this.latest].map(([path, edit]) => [path, edit.text]))
  }

  /** Notified on every edit in the editor (e.g. for auto-reload). */
  subscribeEdits(listener: () => void): () => void {
    this.editListeners.add(listener)
    return () => void this.editListeners.delete(listener)
  }

  /** Files were changed from outside the editor (restore): tell what reacts to edits (class diagram, hints). */
  externalChange(): void {
    this.editListeners.forEach((l) => l())
  }

  /** Called by the editor on every change. */
  edit(path: string, text: string): void {
    this.latest.set(path, { text })
    this.editListeners.forEach((l) => l())
    // a new edit after making room (or reconnecting) deserves a fresh set of automatic retries
    if (this.state.failed.has(path)) this.retryAttempts.delete(path)
    if (!this.state.dirty.has(path)) this.set({ dirty: new Set(this.state.dirty).add(path) })
    clearTimeout(this.timers.get(path))
    this.timers.set(path, setTimeout(() => void this.save(path), this.autosaveMs))
  }

  /**
   * Writes one pending edit. Returns false when the write failed: the edit stays in memory, the path is listed in
   * `state.failed`, and it is retried. This method never rejects, so timers and `pagehide` cannot leave an unhandled
   * rejection behind.
   */
  save(path: string): Promise<boolean> {
    return this.queueWrite(path, async () => {
      const edit = this.latest.get(path)
      if (edit === undefined) {
        this.clearRetry(path)
        return true
      }
      clearTimeout(this.timers.get(path))
      this.timers.delete(path)
      try {
        await this.writeChecked(this.saver, path, edit.text)
      } catch (error) {
        this.markFailed(path, error)
        return false
      }
      this.finishWrite(path, edit)
      return true
    })
  }

  private async writeChecked(target: Fs, path: string, text: string) {
    const expected = this.baseline.get(path)
    if (this.saver !== this.fs || expected === undefined) return target.write(path, text)
    await exclusiveFs(target, async (files) => {
      const current = await files.exists(path) ? await files.read(path) : null
      if (current !== expected && current !== text) {
        this.conflicts.add(path)
        throw new Error('save-conflict')
      }
      if (current !== text) await files.write(path, text)
      this.baseline.set(path, text)
      this.conflicts.delete(path)
    })
  }

  async discardConflict(path: string) {
    if (!this.conflicts.has(path)) return
    await this.queueWrite(path, async () => {
      const edit = this.latest.get(path)
      const text = await this.fs.exists(path) ? await this.fs.read(path) : null
      if (this.latest.get(path) !== edit) return
      this.conflicts.delete(path)
      this.finishWrite(path, edit)
      this.baseline.delete(path)
      this.surface.forget(path)
      if (text !== null && this.state.active === path) {
        this.baseline.set(path, text)
        this.surface.show(path, text)
      }
    })
    if (!this.conflicts.has(path) && !await this.fs.exists(path)) await this.removed(path)
    this.externalChange()
  }

  private queueWrite<T>(path: string, write: () => Promise<T>): Promise<T> {
    const previous = this.writes.get(path)
    const run = previous ? previous.catch(() => {}).then(write) : write()
    this.writes.set(path, run)
    return run.finally(() => {
      if (this.writes.get(path) === run) this.writes.delete(path)
    })
  }

  /** Flush edits and wait for pending writes before exporting or changing projects. */
  async saveAll(): Promise<void> {
    while (this.latest.size || this.writes.size) {
      const paths = new Set([...this.latest.keys(), ...this.writes.keys()])
      const results = await Promise.all([...paths].map((path) =>
        this.latest.has(path) ? this.save(path) : this.writes.get(path)?.then(() => true, () => false)))
      if (results.some((ok) => ok === false)) throw new Error('save-failed')
    }
  }

  /** Try the files that could not be saved again now (the button in the warning bar). Never rejects. */
  async retryAll(): Promise<void> {
    const paths = [...this.state.failed]
    for (const path of paths) {
      this.clearRetry(path)
      this.retryAttempts.delete(path)
    }
    await Promise.all(paths.map((path) => this.save(path)))
  }

  private markSaved(path: string): void {
    const dirty = new Set(this.state.dirty)
    dirty.delete(path)
    const failed = new Set(this.state.failed)
    failed.delete(path)
    if (dirty.size !== this.state.dirty.size || failed.size !== this.state.failed.size) this.set({ dirty, failed })
  }

  private markFailed(path: string, error: unknown): void {
    if (this.conflicts.has(path)) {
      this.clearRetry(path)
      this.set({ failed: new Set(this.state.failed).add(path) })
      return
    }
    console.warn(`Session: ${path} could not be saved`, error)
    if (!this.state.failed.has(path)) this.set({ failed: new Set(this.state.failed).add(path) })
    this.scheduleRetry(path)
  }

  private clearFailed(path: string): void {
    if (!this.state.failed.has(path)) return
    const failed = new Set(this.state.failed)
    failed.delete(path)
    this.set({ failed })
  }

  private scheduleRetry(path: string): void {
    if (this.retryTimers.has(path)) return
    const attempt = this.retryAttempts.get(path) ?? 0
    const delay = this.retryDelays[attempt]
    if (delay === undefined) return
    this.retryAttempts.set(path, attempt + 1)
    this.retryTimers.set(
      path,
      setTimeout(() => {
        this.retryTimers.delete(path)
        void this.save(path)
      }, delay),
    )
  }

  private clearRetry(path: string): void {
    const timer = this.retryTimers.get(path)
    if (timer === undefined) return
    clearTimeout(timer)
    this.retryTimers.delete(path)
  }

  async open(path: string, at?: { line: number; column: number; length: number }): Promise<void> {
    if (!this.state.open.includes(path)) this.set({ open: [...this.state.open, path] })
    await this.show(path)
    if (at && isTextPath(path)) this.surface.reveal(at.line, at.column, at.length)
  }

  async show(path: string): Promise<void> {
    if (isTextPath(path)) {
      const text = await this.readText(path)
      if (!this.latest.has(path) && this.saver === this.fs) {
        if (this.baseline.has(path) && this.baseline.get(path) !== text) this.surface.forget(path)
        this.baseline.set(path, text)
      }
      this.surface.show(path, text)
    }
    else this.surface.clear()
    this.set({ active: path })
  }

  async close(path: string): Promise<void> {
    if (!await this.save(path)) return
    this.baseline.delete(path)
    this.conflicts.delete(path)
    this.surface.forget(path)
    const idx = this.state.open.indexOf(path)
    const open = this.state.open.filter((p) => p !== path)
    this.set({ open })
    if (this.state.active !== path) return
    const next = open[Math.min(idx, open.length - 1)]
    if (next) await this.show(next)
    else {
      this.surface.clear()
      this.set({ active: null })
    }
  }

  /** Write a file from outside the editor (generated import, replace-all) and refresh it if open. */
  writeText(path: string, text: string): Promise<void> {
    const pending = this.latest.get(path)
    return this.queueWrite(path, async () => {
      try {
        await this.writeChecked(this.fs, path, text)
      } catch (error) {
        if (this.latest.has(path)) this.markFailed(path, error)
        throw error
      }
      this.finishWrite(path, pending)
      await this.reload(path)
    })
  }

  private finishWrite(path: string, edit: { text: string } | undefined): void {
    this.clearRetry(path)
    this.retryAttempts.delete(path)
    if (this.latest.get(path) === edit) {
      clearTimeout(this.timers.get(path))
      this.timers.delete(path)
      this.latest.delete(path)
      this.markSaved(path)
    } else {
      this.clearFailed(path)
    }
  }

  /** Re-read an open text file from disk (after it changed on disk). */
  async reload(path: string): Promise<void> {
    if (!this.state.open.includes(path)) return
    this.surface.forget(path)
    if (this.state.active === path) await this.show(path)
  }

  /** A file or folder was removed: close its tabs and drop pending edits. */
  async removed(path: string): Promise<void> {
    for (const p of this.state.open.filter((o) => o === path || o.startsWith(path + '/'))) {
      clearTimeout(this.timers.get(p))
      this.timers.delete(p)
      this.clearRetry(p)
      this.retryAttempts.delete(p)
      this.latest.delete(p)
      const dirty = new Set(this.state.dirty)
      dirty.delete(p)
      const failed = new Set(this.state.failed)
      failed.delete(p)
      this.set({ dirty, failed })
      await this.close(p)
    }
  }

  /** A file or folder moved: keep its tab and any unsaved edit under the new name. */
  async moved(from: string, to: string): Promise<void> {
    const rename = (p: string) => (p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p)
    const affected = this.state.open.filter((p) => rename(p) !== p)
    if (affected.length === 0) return
    const pending = new Map<string, string>()
    for (const p of affected) {
      const text = this.latest.get(p)?.text
      if (text !== undefined) pending.set(rename(p), text)
      clearTimeout(this.timers.get(p))
      this.timers.delete(p)
      this.clearRetry(p)
      this.retryAttempts.delete(p)
      this.latest.delete(p)
      const baseline = this.baseline.get(p)
      this.baseline.delete(p)
      if (baseline !== undefined) this.baseline.set(rename(p), baseline)
      if (this.conflicts.delete(p)) this.conflicts.add(rename(p))
      this.surface.forget(p)
    }
    const wasActive = this.state.active
    const dirty = new Set([...this.state.dirty].filter((p) => !affected.includes(p)))
    const failed = new Set([...this.state.failed].filter((p) => !affected.includes(p)))
    this.set({ open: this.state.open.map(rename), dirty, failed, active: wasActive ? rename(wasActive) : null })
    for (const [path, text] of pending) this.edit(path, text)
    if (wasActive && affected.includes(wasActive)) await this.show(rename(wasActive))
  }

  dispose(): void {
    this.timers.forEach((t) => clearTimeout(t))
    this.timers.clear()
    this.retryTimers.forEach((t) => clearTimeout(t))
    this.retryTimers.clear()
    this.retryAttempts.clear()
    this.listeners.clear()
    this.editListeners.clear()
  }
}
