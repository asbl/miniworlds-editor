import type { Fs } from '../workspace'
import { exclusiveFs } from '../workspace/locked'

export type SnapshotReason = 'open' | 'run' | 'timer' | 'manual' | 'before-restore' | 'before-delete' | 'before-rename' | 'before-join' | 'before-split' | 'before-replace'

export interface Snapshot {
  id: string
  /** Milliseconds since 1970. */
  time: number
  reason: SnapshotReason
  /** Name given by the user (manual snapshots, or renamed later). */
  label?: string
  /** The program ran to its end (or was stopped) without an error in this state: "it worked a minute ago". */
  worked?: boolean
  /** path -> content hash */
  files: Record<string, string>
  /** Total size of the texts in characters (shown, and used for the size limit). */
  size: number
}

export interface HistoryOptions {
  now?: () => number
  /** Most snapshots kept; the oldest automatic ones go first (named ones stay). */
  maxSnapshots?: number
  /** Limit of the stored texts in characters. */
  maxChars?: number
}

const INDEX = 'index.json'
const objectPath = (hash: string) => `objects/${hash}`

/** Fast deterministic 53-bit hash (cyrb53), twice with different seeds plus the length: no practical collisions for texts of a project. */
export function hashText(text: string): string {
  const one = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed
    let h2 = 0x41c6ce57 ^ seed
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i)
      h1 = Math.imul(h1 ^ ch, 2654435761)
      h2 = Math.imul(h2 ^ ch, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
  }
  return `${one(0)}${one(1)}-${text.length.toString(16)}`
}

/**
 * Snapshots of a project's text files: what the user can go back to. Stored in a file system of its own (not the project's):
 * `index.json` lists the snapshots, `objects/<hash>` holds each distinct text once, so hundreds of snapshots of a small
 * project stay small. Pictures are not part of it (they are big and rarely change by accident).
 *
 * Every operation reads the index afresh under the file system's lock. Two tabs (or two History objects) therefore never
 * overwrite each other's snapshots or delete texts that only the other one still refers to.
 */
export class History {
  private queue: Promise<unknown> = Promise.resolve()
  private readonly now: () => number
  private readonly maxSnapshots: number
  private readonly maxChars: number

  constructor(
    private fs: Fs,
    options: HistoryOptions = {},
  ) {
    this.now = options.now ?? Date.now
    this.maxSnapshots = options.maxSnapshots ?? 150
    this.maxChars = options.maxChars ?? 6_000_000
  }

  /** Operations run one after the other and hold the shared project lock for the whole read-modify-write. */
  private exclusive<T>(task: (fs: Fs) => Promise<T>): Promise<T> {
    const run = this.queue.then(
      () => exclusiveFs(this.fs, (fs) => task(fs)),
      () => exclusiveFs(this.fs, (fs) => task(fs)),
    )
    this.queue = run.then(() => undefined, () => undefined)
    return run
  }

  /** Always reads from storage: another tab may have recorded a snapshot since the last operation. */
  private async load(fs: Fs): Promise<Snapshot[]> {
    let text: string
    try {
      text = await fs.read(INDEX)
    } catch (error) {
      if ((await fs.list()).some((file) => file.path === INDEX)) throw error
      return []
    }
    const raw: unknown = JSON.parse(text)
    if (!Array.isArray(raw) || !raw.every(isSnapshot)) throw new Error('invalid-history-index')
    return raw
  }

  private async save(fs: Fs, index: Snapshot[]): Promise<void> {
    await fs.write(INDEX, JSON.stringify(index))
  }

  /** Newest first. */
  list(): Promise<Snapshot[]> {
    return this.exclusive(async (fs) => [...(await this.load(fs))].sort((a, b) => b.time - a.time))
  }

  /**
   * Remember the project as it is now. Returns null when it equals the newest snapshot (nothing new to remember),
   * unless the user asked for it by name.
   */
  record(texts: Record<string, string>, reason: SnapshotReason, label?: string): Promise<Snapshot | null> {
    return this.exclusive(async (fs) => {
      const index = await this.load(fs)
      const files: Record<string, string> = {}
      let size = 0
      for (const [path, text] of Object.entries(texts)) {
        files[path] = hashText(text)
        size += text.length
      }
      const newest = [...index].sort((a, b) => b.time - a.time)[0]
      const unchanged = !label && reason !== 'before-split' && newest && sameFiles(newest.files, files)
      const verify = reason === 'before-split' || reason === 'before-restore'
      for (const [path, text] of Object.entries(texts)) {
        const file = objectPath(files[path] as string)
        const stored = verify ? (await fs.read(file).catch(() => null)) === text : await fs.exists(file)
        if (!stored) await fs.write(file, text)
      }
      if (unchanged) return null
      // ids sort by time; the counter keeps two snapshots in the same millisecond apart
      const time = Math.max(this.now(), (newest?.time ?? 0) + 1)
      const snapshot: Snapshot = { id: `${time.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, time, reason, ...(label ? { label } : {}), files, size }
      index.push(snapshot)
      this.prune(index, snapshot)
      await this.save(fs, index)
      await this.collect(fs, index)
      return snapshot
    })
  }

  /** Marks the state `texts` as one that ran without an error (the snapshot of this very state; made if there is none and `create` allows it: a world that reloads while typing must not fill the history). */
  markWorked(texts: Record<string, string>, create = true): Promise<Snapshot | null> {
    return this.exclusive(async (fs) => {
      const index = await this.load(fs)
      const files = Object.fromEntries(Object.entries(texts).map(([path, text]) => [path, hashText(text)]))
      let snapshot = [...index].sort((a, b) => b.time - a.time).find((s) => sameFiles(s.files, files))
      if (!snapshot) {
        if (!create) return null
        for (const [path, text] of Object.entries(texts)) {
          const file = objectPath(files[path] as string)
          if (!(await fs.exists(file))) await fs.write(file, text)
        }
        const time = Math.max(this.now(), Math.max(0, ...index.map((s) => s.time)) + 1)
        snapshot = { id: `${time.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, time, reason: 'run', files, size: Object.values(texts).reduce((n, x) => n + x.length, 0) }
        index.push(snapshot)
        this.prune(index, snapshot)
      }
      if (!snapshot.worked) {
        snapshot.worked = true
        await this.save(fs, index)
        await this.collect(fs, index)
      }
      return snapshot
    })
  }

  /** The newest state that ran without an error, or null. */
  lastWorked(): Promise<Snapshot | null> {
    return this.exclusive(async (fs) => [...(await this.load(fs))].filter((s) => s.worked).sort((a, b) => b.time - a.time)[0] ?? null)
  }

  /** Read and verify every file before the snapshot can be used for recovery. */
  read(id: string): Promise<Record<string, string>> {
    return this.exclusive(async (fs) => {
      const snapshot = (await this.load(fs)).find((s) => s.id === id)
      if (!snapshot) throw new Error('snapshot-not-found')
      const files = await Promise.all(Object.entries(snapshot.files).map(async ([path, hash]) => {
        const text = await fs.read(objectPath(hash))
        if (hashText(text) !== hash) throw new Error(`Invalid history content: ${path}`)
        return [path, text] as const
      }))
      return Object.fromEntries(files)
    })
  }

  label(id: string, label: string): Promise<void> {
    return this.exclusive(async (fs) => {
      const index = await this.load(fs)
      const snapshot = index.find((s) => s.id === id)
      if (!snapshot) return
      if (label.trim()) snapshot.label = label.trim()
      else delete snapshot.label
      await this.save(fs, index)
    })
  }

  remove(id: string): Promise<void> {
    return this.exclusive(async (fs) => {
      const index = await this.load(fs)
      const at = index.findIndex((s) => s.id === id)
      if (at < 0) return
      index.splice(at, 1)
      await this.save(fs, index)
      await this.collect(fs, index)
    })
  }

  /** Drop old automatic snapshots from the next index. */
  private prune(index: Snapshot[], newest: Snapshot): void {
    // Keep the new snapshot and the latest working version, even if they temporarily exceed the limit.
    const keep = index.filter((s) => s.worked).sort((a, b) => b.time - a.time)[0]
    const oldestAutomatic = () => index.filter((s) => !s.label && s.reason !== 'manual' && s !== keep && s !== newest).sort((a, b) => a.time - b.time)[0]
    const chars = () => {
      // distinct texts only: the same text in many snapshots is stored once
      const seen = new Map<string, number>()
      for (const s of index) for (const hash of Object.values(s.files)) seen.set(hash, Number.parseInt(hash.split('-')[1] as string, 16))
      return [...seen.values()].reduce((a, b) => a + b, 0)
    }
    while (index.length > 1 && (index.length > this.maxSnapshots || chars() > this.maxChars)) {
      const victim = oldestAutomatic()
      if (!victim) break
      index.splice(index.indexOf(victim), 1)
    }
  }

  private async collect(fs: Fs, index: Snapshot[]): Promise<void> {
    const used = new Set(index.flatMap((s) => Object.values(s.files)))
    for (const entry of await fs.list().catch(() => [])) {
      if (entry.kind === 'file' && entry.path.startsWith('objects/') && !used.has(entry.path.slice('objects/'.length))) await fs.remove(entry.path).catch(() => {})
    }
  }
}

function isSnapshot(value: unknown): value is Snapshot {
  const s = value as Snapshot
  return typeof s === 'object' && s !== null && typeof s.id === 'string' && typeof s.time === 'number' && typeof s.files === 'object' && s.files !== null && typeof s.reason === 'string'
}

function sameFiles(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
}

/** `missing`: in the snapshot, not in the project now (restoring brings it back); `new`: in the project, not in the snapshot (a full restore removes it). */
export type FileStatus = 'same' | 'changed' | 'missing' | 'new'

/** How the project's texts differ from a snapshot: what restoring it would change. */
export function compare(snapshot: Record<string, string>, current: Record<string, string>): Record<string, FileStatus> {
  const out: Record<string, FileStatus> = {}
  for (const path of new Set([...Object.keys(snapshot), ...Object.keys(current)])) {
    const inCurrent = Object.hasOwn(current, path)
    const inSnapshot = Object.hasOwn(snapshot, path)
    out[path] = !inCurrent ? 'missing' : !inSnapshot ? 'new' : snapshot[path] === current[path] ? 'same' : 'changed'
  }
  return out
}
