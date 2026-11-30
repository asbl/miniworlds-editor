import { describe, expect, it } from 'vitest'
import { compareVersions, offlineIndex } from './miniworldsIndex.mjs'

const wheel = (version, extra = {}) => ({
  filename: `miniworlds-${version}-py3-none-any.whl`,
  url: `https://files.pythonhosted.org/packages/miniworlds-${version}-py3-none-any.whl`,
  size: 1000,
  digests: { sha256: `sha-${version}` },
  ...extra,
})

describe('offlineIndex', () => {
  it('keeps only runnable, non-yanked pure wheels and mirrors their URLs', () => {
    const { metadata, targets, versions } = offlineIndex({
      info: { version: '4.4.0.16' },
      releases: {
        // PyPI keys are not in numeric order
        '4.4.0.9': [wheel('4.4.0.9')],
        '4.4.0.16': [wheel('4.4.0.16')],
        '3.9.0.1': [wheel('3.9.0.1')],
        '4.4.0.10': [wheel('4.4.0.10', { yanked: true })],
        '4.4.0.11': [wheel('4.4.0.11', { filename: 'miniworlds-4.4.0.11.tar.gz' })],
        '4.5.0rc1': [wheel('4.5.0rc1')],
      },
    })
    expect(versions).toEqual(['4.4.0.16', '4.4.0.9'])
    expect(Object.keys(metadata.releases)).toEqual(versions)
    expect(metadata.releases['4.4.0.9'][0].url).toBe('./wheels/miniworlds-4.4.0.9-py3-none-any.whl')
    expect(targets).toHaveLength(2)
    expect(targets[0]).toMatchObject({ sha256: 'sha-4.4.0.9', url: expect.stringContaining('files.pythonhosted.org') })
    expect(JSON.stringify(metadata)).not.toContain('files.pythonhosted.org')
  })

  it('accepts empty or damaged metadata without throwing', () => {
    expect(offlineIndex({ releases: null }).versions).toEqual([])
    expect(offlineIndex(null).targets).toEqual([])
  })
})

describe('compareVersions', () => {
  it('compares numerically, not lexicographically', () => {
    expect(compareVersions('4.4.0.16', '4.4.0.9')).toBeGreaterThan(0)
    expect(compareVersions('4.0.0.0', '4.0.0')).toBe(0)
  })
})
