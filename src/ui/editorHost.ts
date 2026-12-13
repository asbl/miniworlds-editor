import { basicSetup } from 'codemirror'
import { Decoration, EditorView, keymap, WidgetType, type DecorationSet } from '@codemirror/view'
import { Compartment, EditorSelection, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state'
import { indentUnit } from '@codemirror/language'
import { codeHighlighting } from './highlight'
import { indentWithTab } from '@codemirror/commands'
import { snippet } from '@codemirror/autocomplete'
import { blockStates as statesAt, hasSelf, importChange, methodAnchor, registeredBlock, statementAnchor, type Block, type BlockState } from '../blocks/insert'
import { objectTargets, type ObjectKindOf } from '../uml/objects'
import { infoDialog, openDialog } from './dialogs'
import { python } from '@codemirror/lang-python'
import { diagnosticCount, openLintPanel } from '@codemirror/lint'
import type { Assist } from '../language/assist'
import { t, type Lang } from '../i18n'
import { assistExtensions, forceLinting } from './assistExtensions'
import type { ErrorNote } from '../runtime/explain'
import type { Surface } from './session'
import { numberTools } from '../live/scrub'

/** Texts of CodeMirror's search panel etc.; English is built in. */
const PHRASES: Record<Lang, Record<string, string>> = {
  en: {},
  de: {
    'Go to line': 'Gehe zu Zeile',
    go: 'los',
    Find: 'Suchen',
    Replace: 'Ersetzen',
    next: 'weiter',
    previous: 'zurück',
    all: 'alle',
    'match case': 'Groß-/Kleinschreibung',
    regexp: 'Regex',
    'by word': 'ganzes Wort',
    replace: 'ersetzen',
    'replace all': 'alle ersetzen',
    close: 'schließen',
    'current match': 'aktueller Treffer',
    'on line': 'in Zeile',
    'Folded lines': 'Eingeklappte Zeilen',
    'Unfolded lines': 'Ausgeklappte Zeilen',
    'Fold line': 'Zeile einklappen',
    'Unfold line': 'Zeile ausklappen',
  },
}

/** Where `name` stands as a whole word in a line of code (`.name` first: an attribute), or -1. */
export function findName(line: string, name: string): number {
  const re = new RegExp(`(?<![\\w])${name}(?![\\w])`, 'g')
  let first = -1
  for (const m of line.matchAll(re)) {
    if (line[m.index - 1] === '.') return m.index
    if (first < 0) first = m.index
  }
  return first
}

/** The error message under the failing line, with a button to dismiss it. */
class ErrorNoteWidget extends WidgetType {
  /** `line` is the 1-based failing line; any edit removes the widget, so it stays valid while the widget is shown. */
  constructor(
    private note: ErrorNote,
    private line: number,
  ) {
    super()
  }

  eq(other: ErrorNoteWidget): boolean {
    return other.line === this.line && other.note.title === this.note.title && other.note.tip === this.note.tip && other.note.fix?.right === this.note.fix?.right && !!other.note.restore === !!this.note.restore
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div')
    box.className = 'cm-error-note'
    box.setAttribute('role', 'note')
    box.setAttribute('aria-label', t('errorNote.label'))
    // as wide as the visible editor (not as the longest line), and it stays put when the code is scrolled sideways
    const gutters = view.dom.querySelector<HTMLElement>('.cm-gutters')
    box.style.width = `${Math.max(200, view.scrollDOM.clientWidth - (gutters?.offsetWidth ?? 0) - 12)}px`
    box.style.position = 'sticky'
    box.style.left = '0'
    const title = document.createElement('div')
    title.className = 'cm-error-title'
    title.textContent = this.note.title
    box.append(title)
    if (this.note.tip) {
      const tip = document.createElement('div')
      tip.className = 'cm-error-tip'
      tip.textContent = `💡 ${this.note.tip}`
      box.append(tip)
    }
    const { restore } = this.note
    // the typo fix only where the name really stands on this line: a button that does nothing helps nobody
    const line = view.state.doc.line(Math.min(this.line, view.state.doc.lines))
    const at = this.note.fix ? findName(line.text, this.note.fix.wrong) : -1
    const fix = at >= 0 ? this.note.fix : undefined
    if (fix || restore) {
      const actions = document.createElement('div')
      actions.className = 'cm-error-actions'
      if (fix) {
        const apply = document.createElement('button')
        apply.type = 'button'
        apply.className = 'primary'
        apply.textContent = t('errorNote.fix', { wrong: fix.wrong, right: fix.right })
        apply.addEventListener('click', () => {
          view.dispatch({ changes: { from: line.from + at, to: line.from + at + fix.wrong.length, insert: fix.right }, effects: setErrorLine.of(null) })
          view.focus()
        })
        actions.append(apply)
      }
      if (restore) {
        const back = document.createElement('button')
        back.type = 'button'
        back.textContent = t('errorNote.restore')
        back.addEventListener('click', restore)
        actions.append(back)
      }
      box.append(actions)
    }
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'cm-error-close'
    close.textContent = '×'
    close.setAttribute('aria-label', t('errorNote.close'))
    close.title = t('errorNote.close')
    close.addEventListener('click', () => view.dispatch({ effects: setErrorLine.of(null) }))
    box.append(close)
    return box
  }
}

/** Highlights the line where the program failed (with the message under it); any edit removes the mark. */
const setErrorLine = StateEffect.define<{ line: number; note: ErrorNote | null } | null>()
const errorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    if (tr.docChanged) return Decoration.none
    for (const effect of tr.effects) {
      if (effect.is(setErrorLine)) {
        const mark = effect.value
        if (mark === null) return Decoration.none
        // line 0: no failing line in the project (traceback without a /project/ frame) — the card alone goes to the top of the file
        if (mark.line === 0) {
          if (!mark.note) return Decoration.none
          const line = tr.state.doc.line(1)
          return Decoration.set([Decoration.widget({ widget: new ErrorNoteWidget(mark.note, 1), block: true, side: -1 }).range(line.from)])
        }
        if (mark.line < 1 || mark.line > tr.state.doc.lines) return Decoration.none
        const line = tr.state.doc.line(mark.line)
        const ranges = [Decoration.line({ class: 'cm-error-line' }).range(line.from)]
        if (mark.note) ranges.push(Decoration.widget({ widget: new ErrorNoteWidget(mark.note, mark.line), block: true, side: 1 }).range(line.to))
        return Decoration.set(ranges)
      }
    }
    return deco
  },
  provide: (field) => EditorView.decorations.from(field),
})
/** The mark, and Escape to dismiss it (other Escape handlers - search, completion - go first). */
const errorLine: Extension = [
  errorField,
  keymap.of([
    {
      key: 'Escape',
      run: (view) => {
        if (view.state.field(errorField).size === 0) return false
        view.dispatch({ effects: setErrorLine.of(null) })
        return true
      },
    },
  ]),
]

/** A method the engine just called: its line glows for a moment (and stays lit while it keeps being called). */
const flashLine = StateEffect.define<number | null>()
const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    if (tr.docChanged) deco = Decoration.none
    for (const effect of tr.effects) {
      if (!effect.is(flashLine)) continue
      if (effect.value === null || effect.value < 1 || effect.value > tr.state.doc.lines) return Decoration.none
      return Decoration.set([Decoration.line({ class: 'cm-fired-line' }).range(tr.state.doc.line(effect.value).from)])
    }
    return deco
  },
  provide: (field) => EditorView.decorations.from(field),
})

/**
 * One CodeMirror view, one EditorState per open file (keeps undo history and
 * cursor per tab). Imperative on purpose: the UI framework only mounts it.
 */
/** Working together: the shared text of a file and what it takes to edit it together (kept free of Yjs: see `Collab.editorSource`). */
export interface CollabSource {
  text(path: string): string | undefined
  extensions(path: string): Extension[] | null
}

export class EditorHost implements Surface {
  readonly view: EditorView
  private states = new Map<string, EditorState>()
  private collab: CollabSource | null = null
  /** Somebody who only watches, or whose turn it is not (pair programming): the text cannot be changed. */
  private lock = new Compartment()
  private locked = false
  private current: string | null = null
  private language = new Compartment()
  private assist: Assist | null = null
  private assistExt = assistExtensions(
    () => this.assist,
    () => this.current,
  )
  /** Number of problems in the file shown (hints and lint). */
  onProblems: (count: number) => void = () => {}
  /** A number was changed with the slider, the keys or the colour picker: apply it to the running world. */
  onNumberChange: () => void = () => {}
  /** Which objects count as actors/worlds (from the class model and API index); undefined keeps the syntactic guess. */
  objectKind: ObjectKindOf | undefined = undefined
  private numbers = numberTools(() => this.onNumberChange())
  private lastCount = -1

  constructor(
    parent: HTMLElement,
    private onChange: (path: string, text: string) => void,
    private lang: Lang,
    /** Cursor moved or text changed: file and 1-based line of the main selection. */
    private onCursor: (path: string, line: number) => void = () => {},
  ) {
    this.view = new EditorView({ parent, state: EditorState.create({ doc: '', extensions: [this.language.of(this.phrases())] }) })
    // a long line makes the scroll area scroll sideways; keyboard users need a way in (WCAG 2.1.1, axe: scrollable-region-focusable)
    this.view.scrollDOM.tabIndex = 0
    this.view.scrollDOM.setAttribute('role', 'region')
    this.view.scrollDOM.setAttribute('aria-label', t('a11y.editorScroll', undefined, this.lang))
  }

  private phrases() {
    return EditorState.phrases.of(PHRASES[this.lang])
  }

  private lockExtension(): Extension {
    return [EditorState.readOnly.of(this.locked), EditorView.editable.of(!this.locked)]
  }

  /** Allow or forbid typing (a watcher, or somebody who is not driving). Takes effect in the file shown and in every file shown later. */
  setLocked(locked: boolean): void {
    if (locked === this.locked) return
    this.locked = locked
    this.view.dispatch({ effects: this.lock.reconfigure(this.lockExtension()) })
  }

  /** Connect the editor to a shared project (or, with null, back to plain files). Call before the first file is shown. */
  setCollab(source: CollabSource | null): void {
    this.collab = source
    this.states.clear()
  }

  private createState(path: string, text: string): EditorState {
    const shared = this.collab?.extensions(path) ?? null
    return EditorState.create({
      doc: shared ? (this.collab?.text(path) ?? text) : text,
      extensions: [
        basicSetup,
        // the shared text is the truth; its own undo only takes back one's own typing, so it comes before the ordinary history keys
        ...(shared ?? []),
        this.lock.of(this.lockExtension()),
        python(),
        codeHighlighting,
        errorLine,
        flashField,
        this.numbers,
        this.assistExt,
        this.language.of(this.phrases()),
        // the editing area is a text box for assistive technology: it needs a name (and the file it shows)
        EditorView.contentAttributes.of(() => ({ 'aria-label': t('a11y.editor', { path }, this.lang) })),
        indentUnit.of('    '),
        EditorState.tabSize.of(4),
        keymap.of([indentWithTab, { key: 'Shift-Alt-f', run: () => (void this.format(), true) }]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && this.current === path) {
            this.assist?.wake()
            this.onChange(path, update.state.doc.toString())
          }
          const count = diagnosticCount(update.state)
          if (this.current === path && count !== this.lastCount) {
            this.lastCount = count
            this.onProblems(count)
          }
          if ((update.selectionSet || update.docChanged) && this.current === path) {
            this.onCursor(path, update.state.doc.lineAt(update.state.selection.main.head).number)
          }
        }),
      ],
    })
  }

  show(path: string, text: string): void {
    if (this.current) this.states.set(this.current, this.view.state)
    this.current = path
    // a shared file is always built anew from the shared text: a kept state would miss what the others typed meanwhile
    this.view.setState((!this.collab && this.states.get(path)) || this.createState(path, text))
    this.onCursor(path, this.view.state.doc.lineAt(this.view.state.selection.main.head).number)
    this.lastCount = diagnosticCount(this.view.state)
    this.onProblems(this.lastCount)
    this.view.focus()
  }

  clear(): void {
    if (this.current) this.states.set(this.current, this.view.state)
    this.current = null
    this.view.setState(EditorState.create({ doc: '', extensions: [this.language.of(this.phrases())] }))
    this.lastCount = 0
    this.onProblems(0)
  }

  forget(path: string): void {
    this.states.delete(path)
    if (this.current === path) this.current = null
  }

  /** Select a search hit (1-based line, 0-based column) and scroll it into view. */
  reveal(line: number, column: number, length: number): void {
    const doc = this.view.state.doc
    const row = doc.line(Math.min(Math.max(line, 1), doc.lines))
    const from = Math.min(row.from + column, row.to)
    const to = Math.min(from + length, row.to)
    this.view.dispatch({ selection: EditorSelection.single(from, to), effects: EditorView.scrollIntoView(from, { y: 'center' }) })
    this.view.focus()
  }

  /** Connect the language service; existing and new editors use it from now on. */
  setAssist(assist: Assist | null): void {
    this.assist = assist
    this.relint()
  }

  /** Ask for fresh hints now (the engine API or the service became available). */
  relint(): void {
    if (this.current) forceLinting(this.view)
  }

  openProblems(): void {
    openLintPanel(this.view)
  }

  /** Format the file shown with ruff; false when nothing was done. */
  async format(): Promise<boolean> {
    if (!this.current?.endsWith('.py')) return false
    const before = this.view.state.doc.toString()
    const after = await this.assist?.format(before)
    if (after == null || after === before || this.view.state.doc.toString() !== before) return false
    const head = Math.min(this.view.state.selection.main.head, after.length)
    this.view.dispatch({ changes: { from: 0, to: before.length, insert: after }, selection: { anchor: head } })
    return true
  }

  /**
   * What each of these blocks still needs at the cursor right now: the overview shows it before the click. Read from
   * the live editor state, so the answer matches the file that is actually in front of the pupil.
   */
  blockStates(blocks: readonly Block[]): Map<string, BlockState> {
    return statesAt(this.view.state.doc.toString(), this.view.state.selection.main.head, blocks, this.objectKind)
  }

  /**
   * Put a ready-made block at the cursor (statements) or at the end of the class (methods), add the imports it needs,
   * and let Tab walk through its fields. Refuse self outside a function that binds it.
   */
  insertBlock(block: Block, target?: string): boolean {
    const doc = this.view.state.doc.toString()
    const head = this.view.state.selection.main.head
    const registered = target ? registeredBlock(doc, block, target, this.objectKind) : null
    if (target && !registered) return false
    const anchor = registered?.anchor ?? (block.kind === 'method' ? methodAnchor(doc, head) : statementAnchor(doc, head))
    if (!anchor) return false
    if (block.kind === 'statement' && /\bself\b/.test(block.code) && !hasSelf(doc, anchor)) return false
    const imports = importChange(doc, block.imports)
    const changes: { from: number; to?: number; insert: string }[] = [{ from: anchor.from, to: anchor.to, insert: anchor.insert }]
    let start = anchor.from + anchor.insert.length
    if (imports) {
      changes.push(imports)
      if (imports.from <= anchor.from) start += imports.insert.length
    }
    this.view.dispatch({ changes, selection: { anchor: start }, scrollIntoView: true })
    snippet(registered?.code ?? block.code)(this.view, null, start, start)
    this.view.focus()
    return true
  }

  /** Pupil-facing insertion: outside a class, let an event handler attach to a named instance. */
  async insertBlockWithPrompt(block: Block, heading = t('blocks.button')): Promise<void> {
    if (this.insertBlock(block)) return
    if (block.kind === 'statement') return infoDialog(heading, t('blocks.noSelf'))
    const before = this.view.state.doc.toString()
    const file = this.current
    const targets = objectTargets(before, this.objectKind)
    if (!targets.length) return infoDialog(heading, t('blocks.noTarget'))
    const label = (target: (typeof targets)[number]) =>
      `${target.name} (${target.typeName})${target.scope ? ` · ${target.scope}` : ''}`
    // Keep plain names as values for the common case; only ambiguous names need the line-qualified id.
    const counts = new Map<string, number>()
    for (const target of targets) counts.set(target.name, (counts.get(target.name) ?? 0) + 1)
    const valueOf = (target: (typeof targets)[number]) => (counts.get(target.name) === 1 ? target.name : target.id)
    // A question with only one possible answer is no question: attach to the only instance there is.
    if (targets.length === 1) {
      if (!this.insertBlock(block, valueOf(targets[0]!))) return void infoDialog(heading, t('blocks.changed'))
      return
    }
    const choice = await openDialog({
      title: heading,
      message: t('blocks.register'),
      fields: [{ kind: 'select', key: 'target', label: t('blocks.target'), initial: valueOf(targets[0]!),
        options: targets.map((target) => ({ value: valueOf(target), label: label(target) })) }],
    })
    if (!choice) return
    // Let the modal unmount before focusing the editor and selecting snippet fields.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    if (file !== this.current || before !== this.view.state.doc.toString()) {
      return infoDialog(heading, t('blocks.changed'))
    }
    if (!this.insertBlock(block, String(choice.target))) return void infoDialog(heading, t('blocks.changed'))
  }

  /** Insert text at the cursor (or replace the selection) of the file shown. */
  insertText(text: string): void {
    this.view.dispatch(this.view.state.replaceSelection(text))
    this.view.focus()
  }

  /** Mark (or with null clear) the failing line of the file currently shown, with the message under it when given. */
  markError(line: number | null, note: ErrorNote | null = null): void {
    this.view.dispatch({ effects: setErrorLine.of(line === null ? null : { line, note }) })
  }

  /** The error card without a failing line (traceback without a /project/ frame): it goes to the top of the file shown. */
  markNote(note: ErrorNote | null): void {
    this.view.dispatch({ effects: setErrorLine.of(note ? { line: 0, note } : null) })
  }

  private flashTimer: ReturnType<typeof setTimeout> | null = null

  /** Let the line of a method glow (only when its file is the one shown); it fades about half a second after the last call. */
  flash(path: string, line: number, ms = 500): void {
    if (this.current !== path) return
    this.view.dispatch({ effects: flashLine.of(line) })
    if (this.flashTimer) clearTimeout(this.flashTimer)
    this.flashTimer = setTimeout(() => {
      this.flashTimer = null
      this.view.dispatch({ effects: flashLine.of(null) })
    }, ms)
  }

  /** Remove the error mark in every open file (called when the program starts again). */
  clearErrors(): void {
    for (const [path, state] of this.states) this.states.set(path, state.update({ effects: setErrorLine.of(null) }).state)
    this.view.dispatch({ effects: setErrorLine.of(null) })
  }

  setLang(lang: Lang): void {
    this.lang = lang
    const effects = this.language.reconfigure(this.phrases())
    for (const [path, state] of this.states) this.states.set(path, state.update({ effects }).state)
    this.view.dispatch({ effects })
  }

  destroy(): void {
    this.view.destroy()
  }
}
