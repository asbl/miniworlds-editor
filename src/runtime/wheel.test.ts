import { describe, expect, it } from 'vitest'
import { engineSpec } from './wheel'

const INDEX = 'http://localhost/pypi-miniworlds.json'

const project = {
  info: { version: '4.4.0.16' },
  releases: {
    '4.4.0.9': [{ filename: 'miniworlds-4.4.0.9-py3-none-any.whl', url: './wheels/miniworlds-4.4.0.9-py3-none-any.whl' }],
    '4.4.0.16': [{ filename: 'miniworlds-4.4.0.16-py3-none-any.whl', url: './wheels/miniworlds-4.4.0.16-py3-none-any.whl' }],
  },
}

const fetcher = (body: unknown = project, ok = true, status = ok ? 200 : 404): typeof fetch =>
  (async () => ({ ok, status, json: async () => body })) as unknown as typeof fetch

describe('engineSpec', () => {
  it('uses a PyPI requirement without a local index', async () => {
    expect(await engineSpec(null, '4.4.0.16')).toEqual({ spec: 'miniworlds==4.4.0.16', deps: true })
    expect(await engineSpec(null, null)).toEqual({ spec: 'miniworlds', deps: true })
  })

  it('returns the mirrored wheel as a same-origin URL (micropip fetches it itself)', async () => {
    expect(await engineSpec(INDEX, '4.4.0.9', fetcher())).toEqual({ spec: 'http://localhost/wheels/miniworlds-4.4.0.9-py3-none-any.whl', deps: false })
  })

  it('takes the newest mirrored version when none is requested', async () => {
    expect((await engineSpec(INDEX, null, fetcher())).spec).toContain('4.4.0.16')
  })

  it('fails clearly when the index is broken or the version is missing', async () => {
    await expect(engineSpec(INDEX, null, fetcher(null, false, 503))).rejects.toThrow(/Index nicht verfügbar/)
    await expect(engineSpec(INDEX, '9.9.9.9', fetcher())).rejects.toThrow(/nicht enthalten/)
  })
})
