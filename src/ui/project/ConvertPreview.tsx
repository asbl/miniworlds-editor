import { t } from '../../i18n'
import type { SplitResult } from '../../project/split'

/** What the conversion is about to do, shown before anything is written: what moves, and what stays and why. */
export function ConvertPreview({ plan, entry, createManifest }: { plan: SplitResult; entry: string; createManifest: boolean }) {
  return (
    <div class="convert-preview">
      {plan.moved.length === 0 ? <p>{t('project.convert.nothing')}</p> : (
        <>
          <p>{t('project.convert.moves')}</p>
          <ul>
            {plan.moved.map((move) => (
              <li key={move.name}>
                <code>{t('project.convert.item', { name: move.name, to: move.to })}</code>
              </li>
            ))}
          </ul>
        </>
      )}
      {plan.stayed.length > 0 && (
        <>
          <p>{t('project.convert.stays', { file: entry })}</p>
          <ul>
            {plan.stayed.map((stay, index) => (
              <li key={`${stay.name}:${index}`}>
                <code>{stay.name}</code>{' '}
                <span class="muted small">{t(`project.convert.reason.${stay.reason}` as const, { detail: stay.detail ?? '' })}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {createManifest && plan.moved.length > 0 && <p class="muted small">{t('project.convert.manifest')}</p>}
    </div>
  )
}
