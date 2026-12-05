import type { Lang } from '../i18n'

/**
 * Links into the manual (`miniworldmaker.de`), built from the anchor index that
 * the docs build publishes and the editor ships as a local asset:
 *
 *     {"miniworlds.actors.actor.Actor.add_costume": "api/actor.html#miniworlds.actors.actor.Actor.add_costume"}
 *
 * The engine names the class in `api_index` (`qualname`); the index supplies the
 * page. Engines that predate `qualname` still work: the anchor is then found by
 * its `Class.member` suffix. Anything the index does not know yields `null`, so
 * the panel shows plain text instead of a dead link.
 *
 * Next to it (`help-topics.json`) ships the topic index: the section of
 * `tutorial/errors.md` that explains a kind of error.
 *
 *     {"error-name": "tutorial/errors.html#error-name"}
 *
 * Topic ids are language-independent, like the anchors, so one file serves both
 * languages.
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
      if (typeof target === 'string' && /^api\/[\w-]+\.html#[\w.-]+$/.test(target)) anchors[anchor] = target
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

export const ANCHOR_INDEX_URL = `${import.meta.env.BASE_URL}manual-api-anchors.json`
export const TOPIC_INDEX_URL = `${import.meta.env.BASE_URL}help-topics.json`
let cached: Promise<AnchorIndex | null> | undefined
let cachedTopics: Promise<AnchorIndex | null> | undefined

/**
 * Both languages use the same anchors. Load them from the editor's origin so
 * they also work with the service worker and the production browser policy.
 */
export function loadAnchorIndex(doFetch: typeof fetch = fetch): Promise<AnchorIndex | null> {
  if (cached) return cached
  cached = doFetch(ANCHOR_INDEX_URL)
    .then((response) => (response.ok ? response.text() : null))
    .then((text) => (text === null ? null : parseAnchorIndex(text)))
    .catch(() => null)
    .then((anchors) => {
      if (!anchors) cached = undefined
      return anchors
    })
  return cached
}

/** Read the topic index; `null` for anything that is not a map of error sections. */
export function parseTopicIndex(json: string): AnchorIndex | null {
  try {
    const raw = JSON.parse(json) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const topics: AnchorIndex = Object.create(null)
    for (const [topic, target] of Object.entries(raw as Record<string, unknown>)) {
      if (/^[\w-]+$/.test(topic) && typeof target === 'string' &&
          /^(?:[\w-]+\/)*[\w-]+\.html#[\w-]+$/.test(target) && target.endsWith(`#${topic}`)) {
        topics[topic] = target
      }
    }
    return Object.keys(topics).length > 0 ? topics : null
  } catch {
    return null
  }
}

/**
 * The manual page for an error topic (`error-name`, `error-indent`, …), or `null`
 * when the index has no such section.
 */
export function helpHref(topics: AnchorIndex | null, topic: string | null | undefined, lang: Lang = 'de'): string | null {
  if (!topics || !topic || !Object.hasOwn(topics, topic)) return null
  const target = topics[topic]
  return target ? `${MANUAL_BASE[lang]}${target}` : null
}

/** The topic index the editor ships with, loaded once and reused. */
export function loadHelpTopics(doFetch: typeof fetch = fetch): Promise<AnchorIndex | null> {
  if (cachedTopics) return cachedTopics
  cachedTopics = doFetch(TOPIC_INDEX_URL)
    .then((response) => (response.ok ? response.text() : null))
    .then((text) => (text === null ? null : parseTopicIndex(text)))
    .catch(() => null)
    .then((topics) => {
      if (!topics) cachedTopics = undefined
      return topics
    })
  return cachedTopics
}
