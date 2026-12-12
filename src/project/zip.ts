import { unzipSync, zipSync, type Zippable } from 'fflate'
import type { Fs } from '../workspace'
import { normalizePath } from '../workspace/types'
import { extensionOf } from './search'

export const MAX_ZIP_FILES = 5000
export const MAX_ZIP_BYTES = 150 * 1024 * 1024
const STORED = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'zip', 'ogg', 'mp3'])
export const JUNK = /(^|\/)(__MACOSX|__pycache__|\.git|\.DS_Store|Thumbs\.db)(\/|$)/
const BACKUP_SETTINGS = /^\.miniworlds-editor-backup(?:-\d+)?\.json$/
const BACKUP_FORMAT = 'miniworlds-editor-backup-v1'
const MAX_BACKUP_SETTINGS_BYTES = 65536

/**
 * `overlay` holds pending editor texts (a save failed): they are written into the ZIP instead of the stored bytes,
 * so a backup made at that moment really contains the newest work. The project itself is not changed.
 */
export async function exportZip(fs: Fs, overlay: Record<string, string> = {}, entry?: string): Promise<Uint8Array> {
  const data: Zippable = Object.create(null)
  const encode = new TextEncoder()
  const paths = new Set((await fs.list()).filter((entry) => entry.kind === 'file').map((entry) => entry.path))
  for (const path of Object.keys(overlay)) paths.add(path)
  for (const path of paths) {
    if (JUNK.test(path)) continue
    const bytes = Object.hasOwn(overlay, path) ? encode.encode(overlay[path]) : await fs.readBytes(path)
    // images are already compressed; storing them is faster and not larger
    data[path] = [bytes, { level: STORED.has(extensionOf(path)) ? 0 : 6 }]
  }
  if (entry && Object.hasOwn(data, entry)) {
    let path = '.miniworlds-editor-backup.json'
    for (let i = 2; paths.has(path); i++) path = `.miniworlds-editor-backup-${i}.json`
    data[path] = encode.encode(JSON.stringify({ format: BACKUP_FORMAT, entry }))
  }
  return zipSync(data)
}

export class ZipError extends Error {}

/** If every file sits below one common top folder ("MyProject/…"), returns that prefix. */
export function commonRoot(paths: string[]): string {
  if (paths.length === 0) return ''
  const first = (paths[0] as string).split('/')
  if (first.length < 2) return ''
  const root = first[0] as string
  return paths.every((p) => p.startsWith(root + '/')) ? root + '/' : ''
}

/** Writes the archive's files into `fs`. Existing files with the same path are overwritten. */
export async function importZip(fs: Fs, bytes: Uint8Array, onEntry?: (entry: string) => void): Promise<number> {
  let total = 0
  let count = 0
  let raw: Record<string, Uint8Array>
  try {
    raw = unzipSync(bytes, {
      filter: (file) => {
        if (file.name.endsWith('/') || JUNK.test(file.name)) return false
        if (++count > MAX_ZIP_FILES + Number(!!onEntry)) throw new ZipError('too-many-files')
        total += file.originalSize
        if (total > MAX_ZIP_BYTES + (onEntry ? MAX_BACKUP_SETTINGS_BYTES : 0)) throw new ZipError('too-large')
        return true
      },
    })
  } catch (error) {
    if (error instanceof ZipError) throw error
    throw new ZipError('not-a-zip')
  }
  const names = Object.keys(raw)
  if (names.some((n) => n.split('/').includes('..') || n.startsWith('/'))) throw new ZipError('unsafe-path')
  const strip = commonRoot(names)
  let metadata: string | undefined
  let entry: string | undefined
  if (onEntry) {
    for (const name of names) {
      if (!BACKUP_SETTINGS.test(name.slice(strip.length))) continue
      const contents = raw[name]
      if (!contents || contents.length > MAX_BACKUP_SETTINGS_BYTES) continue
      try {
        const value = JSON.parse(new TextDecoder().decode(contents))
        if (value?.format === BACKUP_FORMAT && typeof value.entry === 'string' &&
          value.entry.endsWith('.py') && Object.hasOwn(raw, strip + value.entry)) {
          metadata = name
          entry = value.entry
        }
      } catch {
        // A user file with a similar name is imported as a normal file.
      }
    }
  }
  const fileCount = names.length - Number(metadata !== undefined)
  if (fileCount > MAX_ZIP_FILES) throw new ZipError('too-many-files')
  if (total - (metadata ? raw[metadata]?.length ?? 0 : 0) > MAX_ZIP_BYTES) throw new ZipError('too-large')
  for (const name of names) {
    if (name === metadata) continue
    const path = normalizePath(strip ? name.slice(strip.length) : name) // rejects ".." (zip-slip)
    await fs.write(path, raw[name] as Uint8Array)
  }
  if (entry) onEntry?.(entry)
  return fileCount
}

