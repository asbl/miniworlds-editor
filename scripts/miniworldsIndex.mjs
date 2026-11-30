// Pure helpers for the offline miniworlds mirror (used by scripts/selfhost.mjs and its tests).
// The editor's runtime rules (plain dotted versions, wheels only, >= 4.0.0.0) are mirrored here on purpose:
// scripts run under Node without TypeScript, and the two copies are covered by the same test data.

export const MIN_RUNNABLE = '4.0.0.0'

export function parseVersion(version) {
  if (typeof version !== 'string' || !/^\d+(\.\d+)*$/.test(version)) return null
  return version.split('.').map(Number)
}

export function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) throw new Error(`Keine gültige Versionsnummer: ${!x ? a : b}`)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * Turns PyPI's project JSON into the small index the editor ships offline.
 * Only installable versions and only their pure wheel survive; the wheel URL becomes a same-origin path.
 * `targets` keeps the original URLs so selfhost.mjs can download the very same files.
 */
export function offlineIndex(project) {
  const releases = {}
  const targets = []
  for (const [version, files] of Object.entries(project?.releases ?? {})) {
    if (!parseVersion(version) || compareVersions(version, MIN_RUNNABLE) < 0) continue
    const wheel = Array.isArray(files)
      ? files.find((f) => f && typeof f.filename === 'string' && f.filename.endsWith('-py3-none-any.whl') && !f.yanked)
      : null
    if (!wheel || typeof wheel.url !== 'string') continue
    releases[version] = [{
      filename: wheel.filename,
      url: `./wheels/${wheel.filename}`,
      size: wheel.size ?? 0,
      ...(wheel.digests?.sha256 ? { digests: { sha256: wheel.digests.sha256 } } : {}),
    }]
    targets.push({ filename: wheel.filename, url: wheel.url, sha256: wheel.digests?.sha256 ?? null })
  }
  const versions = Object.keys(releases).sort((a, b) => compareVersions(b, a))
  const sorted = Object.fromEntries(versions.map((v) => [v, releases[v]]))
  return {
    metadata: { info: { version: project?.info?.version ?? versions[0] ?? '' }, releases: sorted },
    targets,
    versions,
  }
}
