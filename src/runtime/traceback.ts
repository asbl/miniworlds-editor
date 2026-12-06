/** Projects live under this directory inside Pyodide; paths in tracebacks are shown relative to it. */
export const PROJECT_ROOT = '/project'

export interface TraceLocation {
  /** Project-relative POSIX path, e.g. "classes/Krabbe.py". */
  path: string
  line: number
  /**
   * Where on the line Python's markers (`^^^`, `~~^~~`) start, counted from the first character after the line's
   * indentation (Python shows the code with its indentation removed). Absent when the traceback has no markers.
   */
  offset?: number
}

export type Segment = { text: string; link?: TraceLocation }

const FRAME = /File "([^"]+)", line (\d+)/g

function relative(file: string, root: string): string | null {
  return file.startsWith(root + '/') ? file.slice(root.length + 1) : null
}

/** Splits console text into lines; each `File "/project/…", line N` becomes a link segment. Other files stay plain. */
export function linkify(text: string, root = PROJECT_ROOT): Segment[][] {
  return text.split('\n').map((line) => {
    const segments: Segment[] = []
    let last = 0
    for (const m of line.matchAll(FRAME)) {
      const path = relative(m[1] as string, root)
      if (!path) continue
      const start = m.index as number
      if (start > last) segments.push({ text: line.slice(last, start) })
      segments.push({ text: m[0], link: { path, line: Number(m[2]) } })
      last = start + m[0].length
    }
    if (last < line.length || segments.length === 0) segments.push({ text: line.slice(last) })
    return segments
  })
}

/** The innermost project frame of a traceback: where the pupil's code failed, with the marked spot if Python marked one. */
export function errorLocation(text: string, root = PROJECT_ROOT): TraceLocation | null {
  const lines = text.split('\n')
  let found: TraceLocation | null = null
  for (let i = 0; i < lines.length; i++) {
    for (const m of (lines[i] as string).matchAll(FRAME)) {
      const path = relative(m[1] as string, root)
      if (!path) continue
      const offset = markerOffset(lines[i + 1], lines[i + 2])
      found = offset === null ? { path, line: Number(m[2]) } : { path, line: Number(m[2]), offset }
    }
  }
  return found
}

/** The column of the first marker under a quoted code line, relative to the code (both are indented for display). */
function markerOffset(code: string | undefined, markers: string | undefined): number | null {
  if (code === undefined || markers === undefined || code.trim() === '') return null
  const m = /^(\s*)[~^]+\s*$/.exec(markers)
  if (!m) return null
  const indent = (/^\s*/.exec(code) as RegExpExecArray)[0].length
  const offset = (m[1] as string).length - indent
  return offset >= 0 ? offset : null
}

/** `Type: message` of the traceback's last exception line (a dotted type keeps its last part: `pygame.error` → `error`). */
export function parseFinalError(trace: string): { kind: string; message: string } | null {
  const lines = trace.trimEnd().split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^([A-Za-z_][\w.]*?)(?:: (.*))?$/.exec(lines[i] as string)
    if (!m) continue
    const kind = (m[1] as string).split('.').pop() as string
    if (/Error$|^error$|^Exception$|^KeyboardInterrupt$/.test(kind)) return { kind, message: m[2] ?? '' }
    // continuation lines (code, caret, "File …") are skipped; stop at the first non-exception line that is not indented
  }
  return null
}
