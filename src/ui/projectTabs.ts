import type { Workspace } from '../workspace'

export interface EditLease {
  project: string
  release: () => void
}

export function tryEdit(project: string, locks: LockManager): Promise<EditLease | null> {
  return new Promise((resolve, reject) => {
    void locks.request(`miniworlds-editor.edit.${project}`, { ifAvailable: true }, (lock) => {
      if (!lock) return resolve(null)
      return new Promise<void>((release) => resolve({ project, release }))
    }).catch(reject)
  })
}

export function viewerWorkspace({ fs, kind }: Workspace): Workspace {
  const deny = async () => { throw new DOMException('Read-only project', 'NotAllowedError') }
  return { kind, readOnly: true, fs: {
    list: () => fs.list(), exists: path => fs.exists(path), read: path => fs.read(path), readBytes: path => fs.readBytes(path),
    write: deny, remove: deny, rename: deny,
  } }
}

/**
 * Minimal shape of a BroadcastChannel (the browser one, or a fake in tests).
 * Only what presence detection needs.
 */
export interface TabChannel {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  close(): void
}

type Presence = { type: 'hello' | 'here' | 'bye'; id: string }

/** A tab that crashed (or whose pagehide message got lost) is forgotten after this. */
const STALE_AFTER_MS = 45_000
/** How often a tab asks the others whether they are still there. */
const PROBE_MS = 20_000

function browserChannel(name: string): TabChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  return new BroadcastChannel(name)
}

/**
 * Reports whether the same project is open in another tab of this browser.
 *
 * The protocol is deliberately small: every tab says hello now and then, answers a hello with "here", and says bye
 * when it leaves. Messages from the same tab are ignored.
 */
export class ProjectTabs {
  readonly id = Math.random().toString(36).slice(2)
  private channel: TabChannel | null = null
  private readonly seen = new Map<string, number>()
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly project: string,
    private readonly onChange: (otherOpen: boolean) => void,
    private readonly create: (name: string) => TabChannel | null = browserChannel,
  ) {}

  start(): void {
    if (this.channel) return
    const channel = this.create(`miniworlds-editor.project.${this.project}`)
    if (!channel) return
    this.channel = channel
    channel.addEventListener('message', this.onMessage)
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.leave)
    this.probe()
    this.timer = setInterval(() => this.probe(), PROBE_MS)
  }

  dispose(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.leave()
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.leave)
    this.channel?.removeEventListener('message', this.onMessage)
    this.channel?.close()
    this.channel = null
    this.seen.clear()
  }

  private readonly leave = (): void => {
    this.channel?.postMessage({ type: 'bye', id: this.id } satisfies Presence)
  }

  private probe(): void {
    const now = Date.now()
    for (const [id, at] of this.seen) if (now - at > STALE_AFTER_MS) this.seen.delete(id)
    this.emit()
    this.channel?.postMessage({ type: 'hello', id: this.id } satisfies Presence)
  }

  private readonly onMessage = (event: MessageEvent): void => {
    const message = event.data as Presence | null
    if (!message || typeof message.id !== 'string' || message.id === this.id) return
    if (message.type === 'bye') this.seen.delete(message.id)
    else this.seen.set(message.id, Date.now())
    if (message.type === 'hello') this.channel?.postMessage({ type: 'here', id: this.id } satisfies Presence)
    this.emit()
  }

  private emit(): void {
    this.onChange(this.seen.size > 0)
  }
}
