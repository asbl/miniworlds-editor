import { getLang, t, type Lang, type MessageKey } from '../i18n'
import { explainFull as explainFullByRules, type Explanation } from './hints'

/**
 * Plain-language help for a Python error: a short title for the error card plus one or two sentences of advice for a
 * pupil, read from the last line of a traceback ("NameError: name 'x' is not defined. Did you mean: 'y'?"). Returns
 * null for errors it has no good advice for; then the traceback alone has to do.
 */
export function explainFull(trace: string, lang?: Lang): Explanation | null {
  // the cases below answer first (they know the classes/ folder, a missing self, ...); the rule table in hints.ts covers the rest
  return explainKnown(trace, lang) ?? explainFullByRules(trace, lang ?? getLang())
}

/** Only the advice text of `explainFull`, for the console hint line. */
export function explainError(trace: string, lang?: Lang): string | null {
  return explainFull(trace, lang)?.tip ?? null
}

/**
 * The manual topic for the error at the end of a traceback (`error-name`,
 * `error-indent`, …), or null for an error the manual does not cover.
 *
 * The topic follows the exception type, not the advice text: the advice has a
 * dozen variants per type, the manual one section. `error-*` names are what
 * `help-topics.json` publishes; a section renamed in the manual breaks
 * `invoke docs.check` there, not the editor.
 */
export function topicOf(trace: string): string | null {
  const error = parseFinalError(trace)
  if (!error) return null
  switch (error.kind) {
    case 'NameError':
    case 'UnboundLocalError':
      return 'error-name'
    case 'AttributeError':
      return 'error-attribute'
    case 'IndentationError':
    case 'TabError':
      return 'error-indent'
    case 'SyntaxError':
      return 'error-syntax'
    case 'ModuleNotFoundError':
    case 'ImportError':
      return 'error-import'
    // a method called on the class, or a missing self: the manual has one section for it
    case 'TypeError':
      return /'self'/.test(error.message) ? 'error-self' : 'error-type'
    case 'IndexError':
      return 'error-index'
    case 'KeyError':
      return 'error-key'
    case 'ZeroDivisionError':
      return 'error-zero'
    case 'RecursionError':
      return 'error-recursion'
    case 'FileNotFoundError':
    case 'IsADirectoryError':
    case 'PermissionError':
    case 'UnicodeDecodeError':
      return 'error-file'
    case 'error': // pygame.error
      return missingFile(error.message) ? 'error-file' : null
    case 'EOFError':
      return 'error-input'
    case 'ValueError':
      return 'error-value'
    case 'AssertionError':
      return 'error-assert'
    case 'OverflowError':
      return 'error-number'
    default:
      return null
  }
}

function missingFile(message: string): string | undefined {
  return /No such file or directory: '(.+)'/.exec(message)?.[1] ??
    /No file '(.+?)' found/.exec(message)?.[1]
}

function explainKnown(trace: string, lang?: Lang): Explanation | null {
  const error = parseFinalError(trace)
  if (!error) return null
  // every 'explain.…' tip key has a short 'errortitle.…' card title next to it in the catalogs
  const say = (key: MessageKey, params?: Record<string, string | number>): Explanation => ({
    title: t(key.replace(/^explain\./, 'errortitle.') as MessageKey, params, lang),
    tip: t(key, params, lang),
  })
  const { kind, message } = error
  const suggestion = /\.? Did you mean: '([^']+)'\?$/.exec(message)?.[1]
  const plain = message.replace(/\.? Did you mean: '[^']+'\?$/, '')
  let m: RegExpExecArray | null

  switch (kind) {
    case 'NameError':
      if ((m = /^name '(\w+)' is not defined/.exec(plain))) {
        const name = m[1] as string
        return suggestion ? say('explain.name.did', { name, suggestion }) : say('explain.name', { name })
      }
      break
    case 'UnboundLocalError':
      if ((m = /variable '(\w+)'/.exec(plain))) return say('explain.unbound', { name: m[1] as string })
      break
    case 'AttributeError':
      if ((m = /^'NoneType' object has no attribute '(\w+)'/.exec(plain))) return say('explain.none.attr', { attr: m[1] as string })
      if ((m = /^'(\w+)' object has no attribute '(\w+)'/.exec(plain)) || (m = /^(?:module|type object) '(\w+)' has no attribute '(\w+)'/.exec(plain))) {
        const [cls, attr] = [m[1] as string, m[2] as string]
        return suggestion ? say('explain.attr.did', { cls, attr, suggestion }) : say('explain.attr', { cls, attr })
      }
      break
    case 'TypeError':
      if ((m = /^(?:[\w.]+\.)?(\w+)\(\) missing (\d+) required positional arguments?: (.+)$/.exec(plain))) {
        const [fn, args] = [m[1] as string, m[3] as string]
        return args.includes("'self'") ? say('explain.self', { fn }) : say('explain.missingArgs', { fn, args: args.replace(/'/g, '') })
      }
      if ((m = /^(?:[\w.]+\.)?(\w+)\(\) takes (\d+) positional arguments? but (\d+) (?:was|were) given/.exec(plain))) {
        return say('explain.tooManyArgs', { fn: m[1] as string, expected: m[2] as string, given: m[3] as string })
      }
      if ((m = /got an unexpected keyword argument '(\w+)'/.exec(plain))) return say('explain.keyword', { name: m[1] as string })
      if (/^'NoneType' object is not (subscriptable|iterable|callable)/.test(plain) || /^'NoneType' object cannot be interpreted/.test(plain)) return say('explain.none.use')
      if ((m = /^'(\w+)' object is not callable/.exec(plain))) return say('explain.notCallable', { type: m[1] as string })
      if (/^can only concatenate str/.test(plain) || /^can only concatenate/.test(plain)) return say('explain.concat')
      if ((m = /^unsupported operand type\(s\) for ([^:]+): '(\w+)' and '(\w+)'/.exec(plain))) {
        return say('explain.operands', { op: (m[1] as string).trim(), a: m[2] as string, b: m[3] as string })
      }
      if ((m = /^'(\S+)' not supported between instances of '(\w+)' and '(\w+)'/.exec(plain))) {
        return say('explain.operands', { op: m[1] as string, a: m[2] as string, b: m[3] as string })
      }
      if ((m = /^'(\w+)' object cannot be interpreted as an integer/.exec(plain))) return say('explain.integer', { type: m[1] as string })
      break
    case 'ZeroDivisionError':
      return say('explain.zero')
    case 'IndexError':
      return say('explain.index')
    case 'KeyError':
      return say('explain.key', { key: message })
    case 'ValueError':
      if ((m = /^invalid literal for int\(\) with base 10: (.+)$/.exec(plain))) return say('explain.int', { value: m[1] as string })
      if ((m = /^could not convert string to float: (.+)$/.exec(plain))) return say('explain.int', { value: m[1] as string })
      break
    case 'ModuleNotFoundError':
      if ((m = /^No module named '([\w.]+)'/.exec(plain))) return say(/^classes(\.|$)/.test(m[1] as string) ? 'explain.module.classes' : 'explain.module', { name: m[1] as string })
      break
    case 'ImportError':
      if (/partially initialized module/.test(plain)) return say('explain.circular')
      if ((m = /^cannot import name '(\w+)' from '([\w.]+)'/.exec(plain))) return say('explain.import', { name: m[1] as string, module: m[2] as string })
      break
    case 'FileNotFoundError':
    case 'error': { // pygame.error
      const file = missingFile(plain)
      if (file) return say('explain.file', { file })
      break
    }
    case 'RecursionError':
      return say('explain.recursion')
    case 'IndentationError':
      if ((m = /^expected an indented block after (.+) on line (\d+)/.exec(plain))) return say('explain.indent.block', { what: m[1] as string, line: m[2] as string })
      if (/^unexpected indent/.test(plain)) return say('explain.indent.unexpected')
      if (/^unindent does not match/.test(plain)) return say('explain.indent.mismatch')
      return say('explain.indent.other')
    case 'TabError':
      return say('explain.indent.mismatch')
    case 'SyntaxError':
      if (/^Non-UTF-8 code starting with/.test(plain)) return say('explain.encoding')
      if (/^expected ':'/.test(plain)) return say('explain.syntax.colon')
      if ((m = /^'([([{])' was never closed/.exec(plain))) return say('explain.syntax.unclosed', { bracket: m[1] as string })
      if ((m = /^unmatched '([)\]}])'/.exec(plain))) return say('explain.syntax.unmatched', { bracket: m[1] as string })
      if (/^unterminated (triple-quoted )?string literal/.test(plain)) return say('explain.syntax.string')
      if (/Perhaps you forgot a comma/.test(plain)) return say('explain.syntax.comma')
      if (/Maybe you meant '==' instead of '='/.test(plain)) return say('explain.syntax.equals')
      if (/^Missing parentheses in call to 'print'/.test(plain)) return say('explain.syntax.print')
      if (/^'return' outside function/.test(plain)) return say('explain.syntax.return')
      if (/^invalid decimal literal|^invalid character/.test(plain)) return say('explain.syntax.char')
      if (/^expected an indented block/.test(plain)) return say('explain.indent.block', { what: '…', line: '?' })
      return say('explain.syntax.other')
  }
  return null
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

/** What the editor shows under the line where the program failed: a plain-language title for the exception and, if there is one, the longer tip. */
export interface ErrorNote {
  /** Short heading; the raw `Kind: message` only when the error is unknown. */
  title: string
  tip: string | null
  /** A typo Python itself spotted ("Did you mean: 'move'?"): the editor offers to put the right name in. */
  fix?: { wrong: string; right: string }
  /** Puts the program back to the last state that ran; set when there is one (see `useProgram`). */
  restore?: () => void
}

/** The misspelt name and Python's suggestion for it, from a NameError or AttributeError traceback. */
export function typoFix(trace: string): { wrong: string; right: string } | null {
  const error = parseFinalError(trace)
  if (!error || (error.kind !== 'NameError' && error.kind !== 'AttributeError')) return null
  const right = /\.? Did you mean: '(\w+)'\?$/.exec(error.message)?.[1]
  const wrong = /^name '(\w+)' is not defined/.exec(error.message)?.[1] ?? /^'?\w+'? object has no attribute '(\w+)'/.exec(error.message)?.[1] ?? /^(?:module|type object) '\w+' has no attribute '(\w+)'/.exec(error.message)?.[1]
  return right && wrong && right !== wrong ? { wrong, right } : null
}

/** The card under the failing line: a short plain-language title plus the tip, from a whole traceback; null when no exception can be read from it. Unknown errors keep the raw `NameError: …` as the title. */
export function errorNote(trace: string, lang?: Lang): ErrorNote | null {
  const error = parseFinalError(trace)
  if (!error) return null
  const fix = typoFix(trace)
  const full = explainFull(trace, lang)
  const raw = error.message ? `${error.kind}: ${error.message}` : error.kind
  return { title: full?.title ?? raw, tip: full?.tip ?? null, ...(fix ? { fix } : {}) }
}
