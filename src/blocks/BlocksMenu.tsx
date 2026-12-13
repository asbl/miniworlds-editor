import { t, useLang, type MessageKey } from '../i18n'
import { Menu, type MenuItem } from '../ui/Menu'
import { openDialog } from '../ui/dialogs'
import blocks from './blocks.json'
import { GROUPS, preview, type Block } from './insert'

const ALL = blocks as Block[]

/** One button in the editor's tab bar: a list of ready-made pieces of code, grouped; a click puts one at the cursor. */
export function BlocksMenu({ onInsert }: { onInsert: (block: Block) => void }) {
  useLang()
  const items: MenuItem[] = GROUPS.flatMap((group) => [
    { label: t(`blockgroup.${group}` as MessageKey), heading: true, onSelect: () => {} },
    ...ALL.filter((b) => b.group === group).map((b) => ({
      label: t(`block.${b.id}` as MessageKey),
      title: `${t(`block.${b.id}.hint` as MessageKey)}\n\n${preview(b.code)}`,
      help: {
        label: t('blocks.help', { name: t(`block.${b.id}` as MessageKey) }),
        onSelect: async () => {
          await openDialog({
            title: t(`block.${b.id}` as MessageKey),
            message: t(`block.${b.id}.hint` as MessageKey),
            body: <pre class="block-code"><code>{preview(b.code)}</code></pre>,
            info: true,
            submit: 'dialog.close',
          })
        },
      },
      onSelect: () => onInsert(b),
    })),
  ])
  return <Menu label={`＋ ${t('blocks.button')} ▾`} title={t('blocks.title')} items={items} align="right" />
}
