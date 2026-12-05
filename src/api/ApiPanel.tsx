import { useEffect, useMemo, useState } from 'preact/hooks'
import { t, useLang } from '../i18n'
import { chainOf, labelOf, membersOf, snippetFor, translateDoc, type ApiIndex, type ApiMember, type Row } from './apiIndex'
import { manualHref, type AnchorIndex } from './manual'

interface Props {
  index: ApiIndex | null
  /** The engine class of the class the cursor is in; null outside a class. */
  start: string | null
  /** The engine classes the project uses; empty when nothing is known yet. */
  used: string[]
  /** The manual's anchor index, null until the editor has loaded it. */
  anchors: AnchorIndex | null
  onInsert: (member: ApiMember) => void
}

/** Without a class model the two roots are what a program needs; the list follows the code as soon as it is read. */
const ROOTS = ['Actor', 'World']

/** What an actor or world can do: searchable, with the first line of the documentation; a click shows the description first. */
export function ApiPanel({ index, start, used, anchors, onInsert }: Props) {
  const lang = useLang()
  const [chosen, setChosen] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Row | null>(null)
  const [all, setAll] = useState(false)
  const everyName = useMemo(() => Object.keys(index?.classes ?? {}).sort(), [index])
  const names = useMemo(() => {
    if (!index) return []
    if (all) return everyName
    const known = (list: string[]) => list.filter((name) => index.classes[name])
    const concise = used.length > 0 ? known(used) : known(ROOTS)
    const list = concise.length > 0 ? concise : everyName
    return [...new Set([...list, ...(start && index.classes[start] ? [start] : [])])].sort()
  }, [index, used, all, start, everyName])
  const current = chosen && names.includes(chosen) ? chosen : start && names.includes(start) ? start : names.includes('Actor') ? 'Actor' : (names[0] ?? null)
  const docOf = (member: ApiMember) => translateDoc(member.doc, lang)
  const rows = useMemo(() => (index && current ? membersOf(index, chainOf(index, current), query, docOf) : []), [index, current, query, lang])

  useEffect(() => setOpen(null), [index, current])

  if (!index) return <p class="muted small api-note">{t('api.unavailable')}</p>

  const usageOf = (member: ApiMember) => snippetFor(member).replace(/\$\{\d+:([^}]*)\}/g, '$1')
  const kindOf = (member: ApiMember) => t(member.kind === 'method' ? 'api.kind.method' : 'api.kind.property')
  // the class that declares the member, not the one the cursor sits in: the anchor belongs to the definition
  const manual = open ? manualHref(anchors, index, open.from, open.member.name, lang) : null
  const classManual = current ? manualHref(anchors, index, current, null, lang) : null

  return (
    <div class="api-panel">
      <div class="api-tools">
        <label class="api-class">
          <span class="muted small">{start && !chosen ? t('api.forCursor') : t('api.forClass')}</span>
          <select
            value={current ?? ''}
            onChange={(e) => {
              setChosen(e.currentTarget.value)
              setOpen(null)
            }}
            aria-label={t('api.classLabel')}
          >
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <input
          type="search"
          value={query}
          placeholder={t('api.search')}
          aria-label={t('api.search')}
          onInput={(e) => {
            setQuery(e.currentTarget.value)
            setOpen(null)
          }}
        />
        {everyName.length > 2 && (
          <label class="api-all muted small">
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => {
                setAll(e.currentTarget.checked)
                setOpen(null)
              }}
            />
            {t('api.allClasses')}
          </label>
        )}
      </div>
      <p class="muted small api-hint">{t('api.hint')}</p>
      {open ? (
        <div class="api-detail">
          <button type="button" class="api-back" onClick={() => setOpen(null)}>
            ← {t('api.back')}
          </button>
          <div class="api-detail-head">
            <span class="api-label">{labelOf(open.member)}</span>
            <span class="api-kind muted small">
              {kindOf(open.member)} · {t('api.from', { name: open.from })}
            </span>
          </div>
          <p class="api-detail-doc">{docOf(open.member) || t('api.noDoc')}</p>
          <code class="api-usage">{usageOf(open.member)}</code>
          <p class="muted small api-detail-hint">{t('api.insertHint')}</p>
          {manual && (
            <a
              class="api-manual small"
              href={manual}
              target="_blank"
              rel="noreferrer"
              title={t('api.manualTitle', { cls: open.from, member: labelOf(open.member) })}
            >
              {t('api.manual')}
            </a>
          )}
          <button
            type="button"
            class="primary api-add"
            onClick={() => {
              onInsert(open.member)
              setOpen(null)
            }}
          >
            + {t('api.add')}
          </button>
        </div>
      ) : (
        <>
          {classManual && (
            <a class="api-manual small" href={classManual} target="_blank" rel="noreferrer">
              {t('api.manualClass', { cls: current ?? '' })}
            </a>
          )}
          {rows.length === 0 ? (
            <p class="muted small api-note">{t('api.noMatch')}</p>
          ) : (
            <ul class="api-list">
              {rows.map((row) => (
                <li key={`${row.from}.${row.member.name}`}>
                  <button type="button" class="api-row" onClick={() => setOpen(row)} title={t('api.open')}>
                    <span class="api-label">{labelOf(row.member)}</span>
                    {row.from !== current && <span class="api-from muted small">{t('api.from', { name: row.from })}</span>}
                    {row.member.doc && <span class="api-doc small">{docOf(row.member)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
