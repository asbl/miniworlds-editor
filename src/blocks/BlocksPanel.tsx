import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { t, useLang, type MessageKey } from '../i18n'
import blocks from './blocks.json'
import { GROUPS, preview, type Block, type BlockState } from './insert'
import type { Session } from '../ui/session'

const ALL = blocks as Block[]

/** The first line of a block's code: enough to see what it does before opening it. */
const headOf = (code: string) => {
  const [first, ...rest] = preview(code).split('\n')
  return rest.length > 0 ? `${first} …` : (first ?? '')
}

interface Props {
  /** The file in the editor: a block goes there, so what it needs is asked for again when this changes. */
  active: string | null
  /** Where the cursor is: the line is the second reason to ask again. */
  cursor: { path: string; line: number } | null
  /** Every edit asks again too: the panel is open while the pupil writes the code the block needs. */
  session: Session | null
  /** What every block still needs at the cursor right now (see `blockStates` in `./insert`). */
  stateOf: (blocks: readonly Block[]) => Map<string, BlockState>
  onInsert: (block: Block) => void
}

/**
 * The overview of the ready-made blocks in the sidebar: searchable, with the code each of them inserts and with what
 * it still needs at the cursor. A click opens the explanation and the code, the button inserts it.
 */
export function BlocksPanel({ active, cursor, session, stateOf, onInsert }: Props) {
  const lang = useLang()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Block | null>(null)
  const [revision, setRevision] = useState(0)
  const search = useRef<HTMLInputElement>(null)
  const afterInsert = useRef(false)
  useEffect(() => session?.subscribeEdits(() => setRevision((n) => n + 1)), [session])
  // the search is where a look at the overview starts; after an insert the focus belongs to the editor's snippet fields
  useEffect(() => {
    if (open || afterInsert.current) {
      afterInsert.current = false
      return
    }
    search.current?.focus()
  }, [open])
  // bewusst schmal: nur Datei, Zeile und die Zahl der Änderungen ändern, was ein Baustein hier braucht
  const states = useMemo(() => stateOf(ALL), [active, cursor?.path, cursor?.line, revision, lang])
  const python = (active ?? '').endsWith('.py')
  const label = (block: Block) => t(`block.${block.id}` as MessageKey)
  const group = (block: Block) => t(`blockgroup.${block.group}` as MessageKey)
  const kind = (block: Block) => t(block.kind === 'method' ? 'blocks.panel.method' : 'blocks.panel.statement')
  const state = (block: Block): BlockState => states.get(block.id) ?? 'ok'
  // without a Python file in the editor there is nothing to fit, so the list stays silent about it
  const needs = (block: Block) =>
    !python ? '' : state(block) === 'noSelf' ? t('blocks.panel.noSelf') : state(block) === 'noTarget' ? t('blocks.panel.noTarget') : ''
  const wanted = query.trim().toLowerCase()
  const matches = (block: Block) =>
    wanted === '' ||
    [label(block), t(`block.${block.id}.hint` as MessageKey), preview(block.code), group(block)].join(' ').toLowerCase().includes(wanted)

  if (open) {
    return (
      <div class="blocks-panel">
        <button type="button" class="blocks-back" onClick={() => setOpen(null)}>
          ← {t('blocks.panel.back')}
        </button>
        <div class="blocks-detail">
          <h2 class="blocks-detail-title">{label(open)}</h2>
          <p class="muted small blocks-detail-kind">
            {kind(open)} · {group(open)}
          </p>
          <p class="blocks-detail-hint">{t(`block.${open.id}.hint` as MessageKey)}</p>
          <pre class="blocks-code-full">
            <code>{preview(open.code)}</code>
          </pre>
          {needs(open) !== '' && <p class="blocks-needs">{needs(open)}</p>}
          <button
            type="button"
            class="blocks-insert"
            disabled={!python}
            onClick={() => {
              afterInsert.current = true
              onInsert(open)
              setOpen(null)
            }}
          >
            + {t('blocks.panel.insert')}
          </button>
          <p class="muted small">{python ? t('blocks.panel.insertHint') : t('blocks.panel.noFile')}</p>
        </div>
      </div>
    )
  }

  return (
    <div class="blocks-panel">
      <input
        ref={search}
        type="search"
        value={query}
        placeholder={t('blocks.panel.search')}
        aria-label={t('blocks.panel.search')}
        onInput={(e) => setQuery(e.currentTarget.value)}
      />
      <p class="muted small blocks-hint">{python ? t('blocks.panel.hint') : t('blocks.panel.noFile')}</p>
      <div class="blocks-list">
        {GROUPS.map((name) => {
          const members = ALL.filter((block) => block.group === name && matches(block))
          if (members.length === 0) return null
          return (
            <section key={name}>
              <h2 class="blocks-group">{t(`blockgroup.${name}` as MessageKey)}</h2>
              <ul class="blocks-rows">
                {members.map((block) => (
                  <li key={block.id}>
                    <button type="button" class="blocks-row" title={t('blocks.panel.open')} onClick={() => setOpen(block)}>
                      <span class="blocks-row-head">
                        <span class="blocks-label">{label(block)}</span>
                        <span class="blocks-kind">{kind(block)}</span>
                      </span>
                      <span class="blocks-code">{headOf(block.code)}</span>
                      {needs(block) !== '' && <span class="blocks-needs">{needs(block)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
        {ALL.every((block) => !matches(block)) && <p class="muted small blocks-hint">{t('blocks.panel.none')}</p>}
      </div>
    </div>
  )
}
