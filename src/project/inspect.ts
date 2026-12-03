import type { Fs } from '../workspace'
import { decodeText, encodeText } from './encoding'

/**
 * What a project needs to run but a look at the files can already tell: references to pictures and sounds that no file
 * matches (imported projects come with `images\hai.png`, `Bilder/Hai.PNG` or a path from the pupil's own computer), and
 * Python files that are not UTF-8. Every finding names the file and line, and a correction is proposed, never applied.
 */

/** Why a reference does not fit the files, and so also how sure the proposal is. */
export type AssetReason = 'separator' | 'case' | 'absolute' | 'elsewhere' | 'missing'

export interface AssetProblem {
  /** The Python file that names it. */
  file: string
  /** 1-based line of the reference. */
  line: number
  /** The path as written in the code, without the quotes. */
  literal: string
  /** The project file that probably means it; null when nothing fits. */
  found: string | null
  why: AssetReason
}

export interface ProjectCheck {
  /** The project's Python files. */
  python: string[]
  /** Python files that are not UTF-8 (an old Windows editor wrote them). */
  legacy: string[]
  /** Picture and sound references that no file matches. */
  assets: AssetProblem[]
}

/** A quoted path to a picture or a sound, as the engine loads it from the project folder. */
const ASSET = /(['"])([^'"\r\n]{1,200}\.(?:png|jpe?g|gif|webp|bmp|svg|wav|mp3|ogg))\1/gi
/** Reads from the network, not from the project; or a path that is only built while the program runs (`f"…{i}.png"`). */
const NOT_A_PATH = /^(?:https?:|data:|mailto:)|[{}%]/i

interface Index {
  exact: Set<string>
  /** Lower-case path → the path as stored (Windows and macOS do not care about case, this file system does). */
  lower: Map<string, string>
  /** Lower-case file name → the paths with that name. */
  byName: Map<string, string[]>
}

function index(files: readonly string[]): Index {
  const exact = new Set(files)
  const lower = new Map<string, string>()
  const byName = new Map<string, string[]>()
  for (const path of files) {
    lower.set(path.toLowerCase(), path)
    const name = (path.split('/').pop() as string).toLowerCase()
    byName.set(name, [...(byName.get(name) ?? []), path])
  }
  return { exact, lower, byName }
}

/** The only file with this name, or null when there is none or the name is ambiguous. */
function soleMatch(path: string, files: Index): string | null {
  const name = (path.split('/').pop() as string).toLowerCase()
  const same = files.byName.get(name) ?? []
  return same.length === 1 ? (same[0] as string) : null
}

/** A relative path from the folder `base` ('' or "Krabbe/") as the file system sees it ("./" and "../" resolved). */
function join(base: string, path: string): string {
  const out: string[] = []
  for (const part of (base + path).split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..' && out.length > 0 && out[out.length - 1] !== '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

/** The project path `target` as code that runs in `base` has to write it. */
function relative(base: string, target: string): string {
  const from = base.split('/').filter(Boolean)
  const to = target.split('/')
  let common = 0
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/')
}

/** The engine also looks for a picture in `images/`, and under another picture ending (`resolve_path_with_file_endings`). */
const PICTURE = /\.(?:png|jpe?g|gif|webp|bmp|svg)$/i
const PICTURE_ENDINGS = ['jpg', 'jpeg', 'png', 'JPG', 'JPEG', 'PNG']

function engineFinds(path: string, base: string, files: Index): boolean {
  if (files.exact.has(join(base, path))) return true
  if (!PICTURE.test(path)) return false
  const stem = path.replace(PICTURE, '')
  return [stem, `images/${stem}`].some((candidate) => PICTURE_ENDINGS.some((ending) => files.exact.has(join(base, `${candidate}.${ending}`))))
}

type Resolution = { found: string; why: Exclude<AssetReason, 'missing'> } | { found: null; why: 'missing' }

/**
 * What the reference means, or null when it already fits a file. Paths are relative to `base`, the folder of the start
 * file: the program runs there.
 */
function resolve(literal: string, base: string, files: Index): Resolution | null {
  // one or two backslashes in the source ("images\\hai.png") are one separator
  const posix = literal.replace(/\\+/g, '/')
  const absolute = /^[A-Za-z]:\//.test(posix) || posix.startsWith('/')
  if (!absolute) {
    if (literal === posix && engineFinds(posix, base, files)) return null
    if (files.exact.has(join(base, posix))) return { found: posix, why: 'separator' }
    for (const candidate of PICTURE.test(posix) ? [posix, `images/${posix}`] : [posix]) {
      const lower = files.lower.get(join(base, candidate).toLowerCase())
      if (lower === undefined) continue
      const found = relative(base, lower)
      return { found, why: found.toLowerCase() === posix.toLowerCase() && found !== posix ? 'case' : 'separator' }
    }
  }
  // a path from the pupil's own computer ("C:\Users\…\Hai.png") or the wrong folder: the name may still be unique
  const same = soleMatch(posix, files)
  if (same === null) return { found: null, why: 'missing' }
  return { found: relative(base, same), why: absolute ? 'absolute' : 'elsewhere' }
}

function references(text: string): { line: number; literal: string }[] {
  const out: { line: number; literal: string }[] = []
  for (const match of text.matchAll(ASSET)) {
    const literal = match[2] as string
    if (NOT_A_PATH.test(literal)) continue
    out.push({ line: text.slice(0, match.index ?? 0).split('\n').length, literal })
  }
  return out
}

const isPython = (path: string) => path.endsWith('.py')

/** The folder the program runs in: that of the start file, or of the only Python file; '' is the project's root. */
function runFolder(python: readonly string[], entry: string | undefined): string {
  const start = entry !== undefined && python.includes(entry) ? entry : python.length === 1 ? (python[0] as string) : ''
  return start.slice(0, start.lastIndexOf('/') + 1)
}

/** Reads the project and reports what would keep it from running as imported; `entry` is its start file. */
export async function inspectProject(fs: Fs, entry?: string): Promise<ProjectCheck> {
  const paths = (await fs.list()).filter((e) => e.kind === 'file').map((e) => e.path)
  const python = paths.filter(isPython)
  const base = runFolder(python, entry)
  const files = index(paths)
  const legacy: string[] = []
  const assets: AssetProblem[] = []
  for (const file of python) {
    const bytes = await fs.readBytes(file).catch(() => new Uint8Array())
    const { text, legacy: old } = decodeText(bytes)
    if (old) legacy.push(file)
    for (const reference of references(text)) {
      const result = resolve(reference.literal, base, files)
      if (result === null) continue
      assets.push({ file, line: reference.line, literal: reference.literal, found: result.found, why: result.why })
    }
  }
  return { python, legacy, assets }
}

/** The problems a correction can be written for (a missing file has nothing to point at). */
export const fixableAssets = (check: ProjectCheck): AssetProblem[] => check.assets.filter((problem) => problem.found !== null)

/**
 * Writes the proposed paths into the files; returns how many files changed. Only a quoted reference that is exactly the
 * reported one is replaced: "hai.png" must not touch "images/hai.png" or a sentence that mentions the name.
 */
export async function fixAssetPaths(fs: Fs, problems: readonly AssetProblem[]): Promise<number> {
  const byFile = new Map<string, Map<string, string>>()
  for (const problem of problems) {
    if (problem.found === null) continue
    const list = byFile.get(problem.file) ?? new Map<string, string>()
    byFile.set(problem.file, list.set(problem.literal, problem.found))
  }
  let changed = 0
  for (const [file, replacements] of byFile) {
    const { text } = decodeText(await fs.readBytes(file))
    const next = text.replace(ASSET, (match: string, quote: string, literal: string) => {
      const found = replacements.get(literal)
      return found === undefined ? match : `${quote}${found.split(quote).join(`\\${quote}`)}${quote}`
    })
    if (next === text) continue
    await fs.write(file, encodeText(next))
    changed++
  }
  return changed
}

/** Stores the files as UTF-8 (Windows-1252 is what they held); returns how many files changed. */
export async function fixEncoding(fs: Fs, files: readonly string[]): Promise<number> {
  let changed = 0
  for (const file of files) {
    const bytes = await fs.readBytes(file)
    const { text, legacy } = decodeText(bytes)
    if (!legacy) continue
    await fs.write(file, encodeText(text))
    changed++
  }
  return changed
}
