import { t } from '../../i18n'
import type { ProjectCheck } from '../../project/inspect'

/** What `inspectProject` found, as the dialog lists it: named files and lines, so that a finding can be looked up. */
export function CheckReport({ check, name, entry, imported }: { check: ProjectCheck; name: string; entry?: string; imported?: number }) {
  const nothingFound = check.python.length > 0 && check.legacy.length === 0 && check.assets.length === 0
  return (
    <div class="check-report">
      {imported !== undefined && <p class="muted">{t('project.check.imported', { count: imported })}</p>}
      {entry && check.python.includes(entry) && <p class="muted small">{t('project.check.entry', { entry })}</p>}
      {check.python.length === 0 && <p>{t('project.check.noPython', { name })}</p>}
      {check.legacy.length > 0 && (
        <>
          <p>{t('project.check.encoding', { count: check.legacy.length })}</p>
          <ul>
            {check.legacy.map((file) => (
              <li key={file}><code>{file}</code></li>
            ))}
          </ul>
        </>
      )}
      {check.assets.length > 0 && (
        <>
          <p>{t('project.check.assets', { count: check.assets.length })}</p>
          <ul>
            {check.assets.map((problem) => (
              <li key={`${problem.file}:${problem.line}:${problem.literal}`}>
                <code>{t('project.check.where', { file: problem.file, line: problem.line })}</code>{' '}
                {problem.found === null
                  ? t('project.check.assetMissing', { literal: problem.literal })
                  : t('project.check.asset', { literal: problem.literal, found: problem.found })}
              </li>
            ))}
          </ul>
        </>
      )}
      {nothingFound && imported === undefined && <p>{t('project.check.ok', { count: check.python.length })}</p>}
    </div>
  )
}
