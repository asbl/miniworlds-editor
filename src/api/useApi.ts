import { useEffect, useState } from 'preact/hooks'
import type { Runner } from '../runtime/runner'
import { parseIndex, type ApiIndex } from './apiIndex'
import { loadAnchorIndex, type AnchorIndex } from './manual'

const cache = new Map<string, ApiIndex>()

/** The engine's API index for the installed version (fetched from the world's worker once per version). */
export function useApiIndex(runner: Runner, version: string | null, supported: boolean): ApiIndex | null {
  const [loaded, setLoaded] = useState<{ version: string; index: ApiIndex } | null>(null)
  useEffect(() => {
    if (!version || !supported || cache.has(version)) return
    let stale = false
    void runner.rpc<string>('api').then((reply) => {
      if (stale || !reply.ok) return
      const parsed = parseIndex(reply.value)
      if (parsed) {
        cache.set(version, parsed)
        setLoaded({ version, index: parsed })
      }
    })
    return () => {
      stale = true
    }
  }, [runner, version, supported])
  if (!version || !supported) return null
  return cache.get(version) ?? (loaded?.version === version ? loaded.index : null)
}

/**
 * The manual's anchor index. While the editor loads it, the panel shows plain text.
 */
export function useAnchorIndex(): AnchorIndex | null {
  const [anchors, setAnchors] = useState<AnchorIndex | null>(null)
  useEffect(() => {
    let stale = false
    void loadAnchorIndex().then((next) => {
      if (!stale) setAnchors(next)
    })
    return () => {
      stale = true
    }
  }, [])
  return anchors
}
