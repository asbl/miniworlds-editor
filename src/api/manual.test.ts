import { describe, expect, it } from 'vitest'
import type { ApiIndex } from './apiIndex'
import {
  ANCHOR_INDEX_URL,
  MANUAL_BASE,
  TOPIC_INDEX_URL,
  helpHref,
  loadAnchorIndex,
  loadHelpTopics,
  manualHref,
  parseAnchorIndex,
  parseTopicIndex,
} from './manual'

const anchors = {
  'miniworlds.actors.actor.Actor.add_costume': 'api/actor.html#miniworlds.actors.actor.Actor.add_costume',
  'miniworlds.actors.actor.Actor.move': 'api/actor.html#miniworlds.actors.actor.Actor.move',
  'miniworlds.world.world.World.add_background': 'api/world.html#miniworlds.world.world.World.add_background',
}

const index: ApiIndex = {
  classes: {
    Actor: { base: null, kind: 'actor', qualname: 'miniworlds.actors.actor.Actor', members: [] },
    World: { base: null, kind: 'world', qualname: 'miniworlds.world.world.World', members: [] },
  },
}

/** An engine that predates `qualname`: the anchor is only known by its `Class.member` suffix. */
const legacyIndex: ApiIndex = { classes: { Actor: { base: null, kind: 'actor', members: [] } } }

describe('parseAnchorIndex', () => {
  it('reads the published map', () => expect(parseAnchorIndex(JSON.stringify(anchors))).toEqual(anchors))
  it('drops entries that do not point at an anchor', () => {
    const parsed = parseAnchorIndex(JSON.stringify({ a: 'api/actor.html', b: 'api/actor.html#a' }))
    expect(parsed).toEqual({ b: 'api/actor.html#a' })
  })
  it('survives rubbish', () => {
    expect(parseAnchorIndex('nope')).toBeNull()
    expect(parseAnchorIndex('[]')).toBeNull()
    expect(parseAnchorIndex('{}')).toBeNull()
    expect(parseAnchorIndex('{"a": 1}')).toBeNull()
  })
})

describe('manualHref', () => {
  it('builds the page from the qualname', () => {
    expect(manualHref(anchors, index, 'Actor', 'move')).toBe(`${MANUAL_BASE.de}${anchors['miniworlds.actors.actor.Actor.move']}`)
    expect(manualHref(anchors, index, 'World', null)).toBeNull() // the class itself has no anchor in this index
    expect(manualHref(anchors, index, 'World', 'add_background')).toBe(`${MANUAL_BASE.de}${anchors['miniworlds.world.world.World.add_background']}`)
  })
  it('follows the language root', () => {
    expect(manualHref(anchors, index, 'Actor', 'move', 'en')).toBe(`${MANUAL_BASE.en}${anchors['miniworlds.actors.actor.Actor.move']}`)
  })
  it('falls back to the Class.member suffix without a qualname', () => {
    const legacy = { 'x.Actor.move': 'api/actor.html#x.Actor.move' }
    expect(manualHref(legacy, legacyIndex, 'Actor', 'move')).toBe(`${MANUAL_BASE.de}api/actor.html#x.Actor.move`)
    expect(manualHref(legacy, legacyIndex, 'Actor', null)).toBeNull() // no `Actor.Actor` entry
    // a subclass member that is declared in the base stays unreachable without the qualname
    expect(manualHref(anchors, index, 'Shape', 'move')).toBeNull()
  })
  it('returns null instead of a dead link', () => {
    expect(manualHref(null, index, 'Actor', 'move')).toBeNull()
    expect(manualHref(anchors, index, 'Actor', 'nope')).toBeNull()
    expect(manualHref(anchors, index, 'Nope', 'move')).toBeNull()
    expect(manualHref(anchors, index, 'Actor', null)).toBeNull()
  })
})

/** A fetch stub: every call is answered by the next entry of `replies`. */
function fakeFetch(replies: (string | null)[]) {
  const calls: string[] = []
  const doFetch = ((url: string) => {
    calls.push(url)
    const body = replies.shift() ?? null
    return Promise.resolve({ ok: body !== null, text: () => Promise.resolve(body ?? '') } as Response)
  }) as unknown as typeof fetch
  return { doFetch, calls }
}

describe('loadAnchorIndex', () => {
  it('retries failed reads and reuses a successful download from the editor origin', async () => {
    expect(await loadAnchorIndex(fakeFetch([]).doFetch)).toBeNull()
    expect(await loadAnchorIndex(fakeFetch(['<html>not found</html>']).doFetch)).toBeNull()
    const { doFetch, calls } = fakeFetch([JSON.stringify(anchors)])
    const first = await loadAnchorIndex(doFetch)
    const second = await loadAnchorIndex(doFetch)
    expect(first).toEqual(anchors)
    expect(second).toEqual(anchors)
    expect(calls).toEqual([ANCHOR_INDEX_URL])
  })
})

const topics = {
  'error-name': 'tutorial/errors.html#error-name',
  'error-indent': 'tutorial/errors.html#error-indent',
}

describe('parseTopicIndex', () => {
  it('reads the published topic map', () => expect(parseTopicIndex(JSON.stringify(topics))).toEqual(topics))
  it('drops entries that do not point at a section', () => {
    expect(parseTopicIndex(JSON.stringify({
      a: 'tutorial/errors.html', b: 'tutorial/errors.html#b', c: 'https://x/y.html#c',
      d: 'tutorial/errors.html#different', e: '//x/y.html#e',
    }))).toEqual({ b: 'tutorial/errors.html#b' })
  })
  it('leaves the dotted engine anchors to the anchor index', () => {
    // both files are maps of string to string; a topic fragment is a slug, an autodoc id has dots
    expect(parseTopicIndex(JSON.stringify({ 'miniworlds.a.b.C': 'api/actor.html#miniworlds.a.b.C' }))).toBeNull()
  })
  it('survives rubbish', () => {
    expect(parseTopicIndex('nope')).toBeNull()
    expect(parseTopicIndex('[]')).toBeNull()
    expect(parseTopicIndex('{}')).toBeNull()
    expect(parseTopicIndex('{"error-name": 1}')).toBeNull()
  })
})

describe('helpHref', () => {
  it('builds the page from the topic', () => {
    expect(helpHref(topics, 'error-name')).toBe(`${MANUAL_BASE.de}${topics['error-name']}`)
    expect(helpHref(topics, 'error-indent', 'en')).toBe(`${MANUAL_BASE.en}${topics['error-indent']}`)
  })
  it('returns null instead of a dead link', () => {
    expect(helpHref(null, 'error-name')).toBeNull()
    expect(helpHref(topics, 'error-nope')).toBeNull()
    expect(helpHref(topics, 'constructor')).toBeNull()
    expect(helpHref(topics, null)).toBeNull()
    expect(helpHref(topics, undefined)).toBeNull()
  })
})

describe('loadHelpTopics', () => {
  it('reads the shipped index once and retries after a failure', async () => {
    expect(await loadHelpTopics(fakeFetch([]).doFetch)).toBeNull()
    const { doFetch, calls } = fakeFetch([JSON.stringify(topics)])
    expect(await loadHelpTopics(doFetch)).toEqual(topics)
    expect(await loadHelpTopics(doFetch)).toEqual(topics)
    expect(calls).toEqual([TOPIC_INDEX_URL])
  })
})
