import { t } from '../i18n'
import { infoDialog, openDialog } from '../ui/dialogs'
import type { MiniworldsController } from './controller'

/** "Welt speichern": the code of the world as it stands, to copy or to insert into the program. */
export async function saveWorldDialog(controller: MiniworldsController, onInsert?: (code: string) => void): Promise<void> {
  let code = ''
  try {
    code = (await controller.exportCode()) || t('miniworlds.export.empty')
  } catch (error) {
    return void (await infoDialog(t('dialog.error'), error instanceof Error ? error.message : String(error)))
  }
  await openDialog({
    title: t('miniworlds.export.title'),
    message: t('miniworlds.export.hint'),
    body: <pre class="export-code">{code}</pre>,
    info: true,
    extra: [
      { label: t('miniworlds.export.copy'), onClick: () => void navigator.clipboard?.writeText(code) },
      ...(onInsert ? [{ label: t('miniworlds.export.insert'), onClick: () => onInsert(code + '\n'), close: true }] : []),
    ],
  })
}
