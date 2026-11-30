/**
 * Installs miniworlds from a mirrored wheel when `config.json` names a local index.
 * Both Pyodide workers use this: without it a fresh offline browser would still ask PyPI for the wheel.
 * micropip treats a leading "/..." as a URL and fetches it from the page origin, so the wheel is passed as a
 * resolved same-origin URL (not as a Pyodide file-system path). numpy and pygame-ce are already loaded as
 * Pyodide packages (and deliberately excluded in the language worker), hence deps=False for mirrored wheels.
 */
import { availableVersions, type PyPiProject } from '../packages/versions'

export interface EngineSpec {
  /** A micropip requirement or a wheel URL. */
  spec: string
  deps: boolean
}

export async function engineSpec(
  indexUrl: string | null,
  version: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<EngineSpec> {
  if (!indexUrl) return { spec: version ? `miniworlds==${version}` : 'miniworlds', deps: true }

  const index = await fetchImpl(indexUrl)
  if (!index.ok) throw new Error(`miniworlds-Index nicht verfügbar (HTTP ${index.status})`)
  const project = (await index.json()) as PyPiProject
  const versions = availableVersions(project)
  const chosen = version ? versions.find((v) => v.version === version) : versions[0]
  if (!chosen) throw new Error(`miniworlds ${version ?? '(neueste)'} ist im Offline-Index nicht enthalten`)

  // A worker resolves relative addresses against its own script, not the page: resolve against the index instead.
  let wheelUrl = chosen.wheelUrl
  try {
    wheelUrl = new URL(chosen.wheelUrl, indexUrl).href
  } catch { /* a relative index in a test keeps its literal address */ }
  return { spec: wheelUrl, deps: false }
}
