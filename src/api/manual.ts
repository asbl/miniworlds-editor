import type { Lang } from '../i18n'

/**
 * Links into the manual (`miniworldmaker.de`), built from the anchor index that
 * every docs build publishes next to its pages:
 *
 *     {"miniworlds.actors.actor.Actor.add_costume": "api/actor.html#miniworlds.actors.actor.Actor.add_costume"}
 *
 * The engine names the class in `api_index` (`qualname`); the index supplies the
 * page. Engines that predate `qualname` still work: the anchor is then found by
 * its `Class.member` suffix. Anything the index does not know yields `null`, so
 * the panel shows plain text instead of a dead link.
 */
export const MANUAL_BASE: Record<Lang, string> = {
  de: 'https://miniworldmaker.de/de/',
  en: 'https://miniworldmaker.de/en/',
}

export type AnchorIndex = Record<string, string>

/** Read the published index; `null` for anything that is not a map of anchors. */
export function parseAnchorIndex(json: string): AnchorIndex | null {
  try {
    const raw = JSON.parse(json) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const anchors: AnchorIndex = {}
    for (const [anchor, target] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof target === 'string' && target.includes('#')) anchors[anchor] = target
    }
    return Object.keys(anchors).length > 0 ? anchors : null
  } catch {
    return null
  }
}

/** The dotted path of a class, as `api_index` reports it since miniworlds 4.4.0.20. */
function qualnameOf(index: { classes: Record<string, { qualname?: string }> } | null, className: string): string | null {
  return index?.classes[className]?.qualname ?? null
}

/**
 * The manual page for a class or one of its members, or `null` when the index has
 * no entry for it.
 *
 * `qualname` is the authoritative anchor prefix. Without it (older engine, older
 * published index) the entry is matched by its `Class.member` suffix, which is
 * unique enough for the engine's own classes.
 */
export function manualHref(
  anchors: AnchorIndex | null,
  index: { classes: Record<string, { qualname?: string }> } | null,
  className: string,
  member: string | null = null,
  lang: Lang = 'de',
): string | null {
  if (!anchors) return null
  const suffix = member ? `${className}.${member}` : className
  const qualname = qualnameOf(index, className)
  const key = qualname
    ? member
      ? `${qualname}.${member}`
      : qualname
    : Object.keys(anchors).find((anchor) => anchor === suffix || anchor.endsWith(`.${suffix}`)) ?? null
  if (!key) return null
  const target = anchors[key]
  return target ? `${MANUAL_BASE[lang]}${target}` : null
}

const cache = new Map<Lang, Promise<AnchorIndex | null>>()

/**
 * Fetch the index once per language and session, then reuse it.
 *
 * The manual is a separate site: an offline editor, a school network without
 * the docs or a language root without the file all end here as `null`. A failed
 * attempt is not cached, so the next open tries again.
 */
export function loadAnchorIndex(lang: Lang, doFetch: typeof fetch = fetch): Promise<AnchorIndex | null> {
  const cached = cache.get(lang)
  if (cached) return cached
  const request = doFetch(`${MANUAL_BASE[lang]}api_anchors.json`)
    .then((response) => (response.ok ? response.text() : null))
    .then((text) => (text === null ? null : parseAnchorIndex(text)))
    .catch(() => null)
    .then((anchors) => {
      if (!anchors) cache.delete(lang)
      return anchors
    })
  cache.set(lang, request)
  return request
}
