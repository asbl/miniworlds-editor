import type { Fs } from '../workspace'
import { exclusiveFs } from '../workspace/locked'
import { isProgramText } from '../history/restore'
import { CLASS_DIR } from './classes'
import { MANIFEST_FILE, serializeManifest } from './manifest'
import type { ProjectSettings } from './settings'
import { splitClasses, type SplitResult } from './split'

export interface ClassConversion {
  entry: string
  plan: SplitResult
  texts: Record<string, string>
  manifestWritten: boolean
}

export interface ConvertDeps {
  fs: Fs
  project: string
  entry: string
  settings: ProjectSettings
  expected?: ClassConversion
  /** Persist the exact state that is about to be changed. */
  record?: (texts: Record<string, string>) => Promise<unknown>
}

export interface ConvertOutcome extends SplitResult {
  manifestWritten: boolean
  undo?: () => Promise<void>
}

export class ConversionChanged extends Error {}

async function inspect(fs: Fs, entry: string): Promise<ClassConversion> {
  const entries = await fs.list()
  const texts = Object.fromEntries(await Promise.all(entries
    .filter((file) => file.kind === 'file' && (isProgramText(file.path) || file.path === entry))
    .map(async (file) => [file.path, await fs.read(file.path)] as const)))
  const occupied = entries
    .filter((file) => file.kind === 'dir' ? file.path !== CLASS_DIR : file.path === CLASS_DIR || !Object.hasOwn(texts, file.path))
    .map((file) => file.path)
  const plan = splitClasses(texts, { entry, occupied })
  const manifestWritten = !Object.hasOwn(texts, MANIFEST_FILE)
  return { entry, plan, texts, manifestWritten }
}

export function previewClassConversion(fs: Fs, entry: string): Promise<ClassConversion> {
  return exclusiveFs(fs, (raw) => inspect(raw, entry))
}

/** Validation, snapshot, changes and any rollback run under the same project lock. */
export function convertToClassFiles(deps: ConvertDeps): Promise<ConvertOutcome> {
  return exclusiveFs(deps.fs, async (fs) => {
    const current = await inspect(fs, deps.entry)
    const { plan, texts, manifestWritten } = current
    if (deps.expected && (deps.expected.entry !== current.entry ||
      JSON.stringify(deps.expected.plan) !== JSON.stringify(plan) ||
      JSON.stringify(deps.expected.texts) !== JSON.stringify(texts))) throw new ConversionChanged()
    if (!plan.ok || plan.moved.length === 0) return { ...plan, manifestWritten: false }

    const layout = await fs.list()
    if (layout.some((file) => (file.path === CLASS_DIR && file.kind === 'file') ||
      (file.path === MANIFEST_FILE && file.kind === 'dir'))) throw new Error('Class or manifest path is occupied')
    const writes = { ...plan.files }
    if (manifestWritten) writes[MANIFEST_FILE] = serializeManifest({
      name: deps.project,
      miniworlds: deps.settings.miniworlds,
      entry: deps.entry,
      packages: deps.settings.packages,
    })

    const encoder = new TextEncoder()
    const after = new Map(Object.entries(writes).map(([path, text]) => [path, encoder.encode(text)]))
    const before = new Map<string, Uint8Array | null>()
    for (const path of after.keys())
      before.set(path, (await fs.exists(path)) ? await fs.readBytes(path) : null)
    await deps.record?.(texts)
    await applyFiles(fs, after, before)

    // Keep a precise inverse for the result dialog, independent of history storage.
    const undo = () => exclusiveFs(deps.fs, async (raw) => {
      for (const [path, expected] of after) {
        if (!(await raw.exists(path))) throw new ConversionChanged()
        const actual = await raw.readBytes(path)
        if (actual.length !== expected.length || !expected.every((byte, i) => byte === actual[i])) {
          throw new ConversionChanged()
        }
      }
      await applyFiles(raw, before, after)
      if (!layout.some((file) => file.path === CLASS_DIR)) {
        const entries = await raw.list().catch(() => null)
        if (entries && !entries.some((file) => file.path.startsWith(CLASS_DIR + '/'))) {
          await raw.remove(CLASS_DIR).catch(() => {})
        }
      }
    })
    return { ...plan, manifestWritten, undo }
  })
}

/** Apply a replacement set while the caller holds the lock, restoring attempted paths on failure. */
async function applyFiles(
  fs: Fs,
  next: ReadonlyMap<string, Uint8Array | null>,
  previous: ReadonlyMap<string, Uint8Array | null>,
): Promise<void> {
  const change = async (path: string, content: Uint8Array | null | undefined) => {
    if (content != null) await fs.write(path, content)
    else if (await fs.exists(path)) await fs.remove(path)
  }
  const attempted: string[] = []
  try {
    for (const [path, content] of next) {
      attempted.push(path)
      await change(path, content)
    }
  } catch (error) {
    const failures: unknown[] = []
    for (const path of attempted.reverse()) {
      try {
        await change(path, previous.get(path))
      } catch (rollbackError) {
        failures.push(rollbackError)
      }
    }
    if (failures.length) throw new AggregateError([error, ...failures], 'Class conversion rollback failed', { cause: error })
    throw error
  }
}
