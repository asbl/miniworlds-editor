import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

let hasPython = true
try {
  execFileSync('python3', ['--version'], { stdio: 'ignore' })
} catch {
  hasPython = false
}

const frontend = {
  component: 'miniworlds-editor',
  version: '1.0.0',
  api: { min: 1, max: 1 },
  requires: { backend_api: { min: 1, max: 1 }, capabilities: ['project-files'] },
  capabilities: ['read-only-preview'],
}
const backend = {
  component: 'miniworlds-editor-backend',
  version: '1.0.0',
  api: { min: 1, max: 1 },
  requires: { frontend_api: { min: 1, max: 1 }, capabilities: ['read-only-preview'] },
  capabilities: ['project-files', 'lti-bind'],
}
const lti = {
  component: 'miniworlds-lti',
  version: '1.0.0',
  api: { min: 1, max: 1 },
  requires: { backend_api: { min: 1, max: 1 }, capabilities: ['lti-bind'] },
  capabilities: [],
}

function run({ backendManifest = backend, ltiManifest = lti, withLti = true }) {
  const dir = mkdtempSync(join(tmpdir(), 'compat-'))
  const write = (name, manifest) => {
    const p = join(dir, `${name}.json`)
    writeFileSync(p, JSON.stringify(manifest))
    return p
  }
  const argv = ['scripts/check_compatibility.py', '--frontend', write('frontend', frontend), '--backend', write('backend', backendManifest)]
  if (withLti) argv.push('--lti', write('lti', ltiManifest))
  try {
    const stdout = execFileSync('python3', argv, { encoding: 'utf8' })
    return { code: 0, result: JSON.parse(stdout) }
  } catch (error) {
    return { code: error.status, result: error.stdout ? JSON.parse(error.stdout) : null, stderr: error.stderr?.toString() }
  }
}

describe('check_compatibility.py', () => {
  it.runIf(hasPython)('accepts frontend, backend and LTI manifest when everything matches', () => {
    const { code, result } = run({})
    expect(code).toBe(0)
    expect(result.compatible).toBe(true)
    expect(result.actions).toEqual([])
    expect(result.lti).toBe('1.0.0')
  })

  it.runIf(hasPython)('reports a missing backend capability required by the LTI service', () => {
    const broken = { ...backend, capabilities: backend.capabilities.filter((c) => c !== 'lti-bind') }
    const { code, result } = run({ backendManifest: broken })
    expect(code).toBe(1)
    expect(result.compatible).toBe(false)
    expect(result.actions.join('\n')).toContain('lti-bind')
    expect(result.actions.join('\n')).toContain('LTI-Dienst')
  })

  it.runIf(hasPython)('still works without --lti (backward compatible)', () => {
    const { code, result } = run({ withLti: false })
    expect(code).toBe(0)
    expect(result.compatible).toBe(true)
    expect(result.lti).toBeUndefined()
  })

  it.runIf(hasPython)('rejects an LTI manifest of the wrong component', () => {
    const { code, stderr } = run({ ltiManifest: { ...lti, component: 'something-else' } })
    expect(code).toBe(2)
    expect(stderr).toContain('LTI')
  })
})
