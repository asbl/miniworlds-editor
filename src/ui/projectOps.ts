import { h } from 'preact'
import { ProjectChoices } from './project/ProjectChoices'
import { t } from '../i18n'
import { getLang } from '../i18n'
import { createProject } from '../project/create'
import { createFromTemplate, TEMPLATES } from '../templates'
import { exportZip, importZip, ZipError } from '../project/zip'
import { FolderError, importFolder, isSkipped, type FolderSource } from '../project/folder'
import { detectKind, ENTRY_DEFAULT, MANIFEST_FILE } from '../project/manifest'
import { copyAll, validateProjectName, type ProjectStore, type Workspace } from '../workspace'
import { infoDialog, openDialog, confirmDialog } from './dialogs'
import { History } from '../history/history'
import { browserKeyValue, loadSettings, saveSettings } from '../project/settings'
import { ConversionChanged, convertToClassFiles, previewClassConversion } from '../project/convert'
import { pickEntry } from './pickEntry'
import { ConvertPreview } from './project/ConvertPreview'
import { CheckReport } from './project/CheckReport'
import { fixAssetPaths, fixEncoding, fixableAssets, inspectProject } from '../project/inspect'

const LAST_KEY = 'miniworlds-editor.project'

export function rememberProject(name: string): void {
  try {
    localStorage.setItem(LAST_KEY, name)
  } catch {
    /* ignore */
  }
}
export function lastProject(): string | null {
  try {
    return localStorage.getItem(LAST_KEY)
  } catch {
    return null
  }
}

/** "name" → "name 2" → … until free. */
export async function uniqueProjectName(store: ProjectStore, base: string): Promise<string> {
  const stem = base.trim().slice(0, 56) || t('project.untitled')
  if (!(await store.exists(stem))) return stem
  for (let n = 2; ; n++) if (!(await store.exists(`${stem} ${n}`))) return `${stem} ${n}`
}

function starterNames() {
  return {
    worldName: t('starter.world'),
    actorName: t('starter.actor'),
    worldVar: t('starter.worldVar'),
    actorVar: t('starter.actorVar'),
    lang: getLang(),
  }
}

export async function createStarterProject(store: ProjectStore, name: string, kind: 'project' | 'legacy', miniworlds: string | null): Promise<void> {
  const { fs } = await store.open(name)
  await createProject(fs, { kind, name, miniworlds, ...starterNames() })
}

/** Dialog flow; returns the new project's name or null when cancelled. */
export async function promptNewProject(store: ProjectStore, miniworlds: string | null): Promise<string | null> {
  let choice = 'project'
  const values = await openDialog({
    title: t('project.new'),
    body: h(ProjectChoices, { onChange: (kind: string) => { choice = kind } }),
    fields: [
      { kind: 'text', key: 'name', label: t('project.name'), initial: await uniqueProjectName(store, t('project.untitled')) },
    ],
    submit: 'dialog.create',
    validate: async (v) => nameProblem(store, String(v.name)),
  })
  if (!values) return null
  const name = validateProjectName(String(values.name))
  const template = TEMPLATES.find((tpl) => `tpl:${tpl.id}` === choice)
  if (template) await createFromTemplate((await store.open(name)).fs, { template, lang: getLang(), name, miniworlds })
  else await createStarterProject(store, name, choice as 'project' | 'legacy', miniworlds)
  return name
}

/** A project with the tasks of a template, named after it ("Krabbe frisst Würmer", "… 2"); returns the name. */
export async function createTemplateProject(store: ProjectStore, templateId: string, miniworlds: string | null): Promise<string> {
  const template = TEMPLATES.find((tpl) => tpl.id === templateId)
  if (!template) throw new Error(`unknown template ${templateId}`)
  const text = template.text[getLang()] ?? template.text.de
  const name = await uniqueProjectName(store, text.title)
  await createFromTemplate((await store.open(name)).fs, { template, lang: getLang(), name, miniworlds })
  return name
}

async function nameProblem(store: ProjectStore, raw: string, allowSame?: string): Promise<string | null> {
  let name: string
  try {
    name = validateProjectName(raw)
  } catch {
    return t('project.invalidName')
  }
  return name !== allowSame && (await store.exists(name)) ? t('project.exists') : null
}

export async function promptRenameProject(store: ProjectStore, current: string): Promise<string | null> {
  const values = await openDialog({
    title: t('project.rename'),
    fields: [{ kind: 'text', key: 'name', label: t('project.name'), initial: current }],
    validate: (v) => nameProblem(store, String(v.name), current),
  })
  if (!values) return null
  const name = validateProjectName(String(values.name))
  if (name === current) return current
  const from = await store.open(current)
  const to = await store.open(name)
  await copyAll(from.fs, to.fs)
  if (from.history && to.history) await copyAll(from.history, to.history).catch(() => {}) // the history moves with the project
  await store.remove(current)
  return name
}

export async function duplicateProject(store: ProjectStore, current: string): Promise<string> {
  const name = await uniqueProjectName(store, t('project.copySuffix', { name: current }))
  await copyAll((await store.open(current)).fs, (await store.open(name)).fs)
  return name
}

export async function promptDeleteProject(store: ProjectStore, name: string): Promise<boolean> {
  if (!(await confirmDialog(t('project.delete'), t('project.deleteConfirm', { name })))) return false
  await store.remove(name)
  return true
}

function download(filename: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export interface ImportOptions {
  /** Classes of the start file get files of their own (`docs/klassen-split.md`). */
  split?: boolean
}

export interface CheckOptions {
  /** Files just imported: the dialog then always confirms the import, also when nothing is wrong. */
  imported?: number
  /** Report the state even when nothing was found (the check opened from the menu). */
  force?: boolean
}

/** How often the check may correct and ask again: every round fixes at least one finding, five is far more than real. */
const CHECK_ROUNDS = 5

/**
 * "Projekt prüfen": names what would keep an imported project from running — picture and sound references that no file
 * matches, Python files from an old Windows editor, no Python file at all — and offers the corrections. Nothing is written
 * without a click, and after a correction the check runs again, so the pupil sees what is left.
 */
export async function checkProject(workspace: Workspace, name: string, options: CheckOptions = {}): Promise<number> {
  const entries = await workspace.fs.list()
  const kind = detectKind(entries)
  const entry = (await loadSettings(workspace.fs, kind, name, browserKeyValue())).entry
  let state = options
  let written = 0
  for (let round = 0; round < CHECK_ROUNDS; round++) {
    const check = await inspectProject(workspace.fs, entry)
    const fixable = fixableAssets(check)
    const findings = fixable.length > 0 || check.assets.length > 0 || check.legacy.length > 0 || check.python.length === 0
    if (state.imported === undefined && !findings && !state.force) return written
    const actions: { label: string; apply: () => Promise<number> }[] = []
    if (!workspace.readOnly) {
      if (fixable.length > 0) actions.push({ label: t('project.check.fixAssets'), apply: () => fixAssetPaths(workspace.fs, fixable) })
      if (check.legacy.length > 0) actions.push({ label: t('project.check.fixEncoding'), apply: () => fixEncoding(workspace.fs, check.legacy) })
    }
    let chosen: (() => Promise<number>) | null = null
    await openDialog({
      title: t('project.check.title'),
      body: h(CheckReport, { check, name, entry, imported: state.imported }),
      info: actions.length === 0,
      extra: actions.map((action) => ({ label: action.label, close: true, onClick: () => { chosen = action.apply } })),
    })
    if (!chosen) return written
    const apply = chosen as () => Promise<number>
    state = { imported: undefined, force: true }
    const changed = await apply()
    written += changed
    if (changed === 0) return written // the correction could not write anything: asking again would only repeat itself
  }
  return written
}

async function finishImport(workspace: Workspace, name: string, options: ImportOptions, zipCount?: number): Promise<void> {
  try {
    const entries = await workspace.fs.list()
    const paths = entries.filter((file) => file.kind === 'file').map((file) => file.path)
    const kind = detectKind(entries)
    const store = browserKeyValue()
    const settings = await loadSettings(workspace.fs, kind, name, store)
    const entry = await pickEntry(workspace.fs, paths, settings.entry, 'dialog.ok')
    if (entry && entry !== settings.entry) await saveSettings(workspace.fs, kind, name, store, { ...settings, entry })
    if (entry && options.split && await promptConvertToClasses(workspace, name)) return
    await checkProject(workspace, name, { imported: zipCount })
  } catch (error) {
    await infoDialog(t('dialog.error'), t('project.importSetupFailed', { reason: String(error) }))
  }
}

/** Preview a conversion and repeat the confirmation if another writer changed the project. */
export async function promptConvertToClasses(workspace: Workspace, name: string): Promise<boolean> {
  const history = workspace.history ? new History(workspace.history) : null
  for (;;) {
    const entries = await workspace.fs.list()
    const kind = detectKind(entries)
    const store = browserKeyValue()
    const settings = await loadSettings(workspace.fs, kind, name, store)
    const paths = entries.filter((file) => file.kind === 'file').map((file) => file.path)
    const entry = await pickEntry(workspace.fs, paths, settings.entry, 'dialog.ok')
    if (!entry) {
      if (!paths.some((path) => path.endsWith('.py'))) {
        await infoDialog(t('project.convert.title'), t('project.convert.missing', { file: settings.entry }))
      }
      return false
    }
    if (entry !== settings.entry) await saveSettings(workspace.fs, kind, name, store, { ...settings, entry })
    const expected = await previewClassConversion(workspace.fs, entry)
    const { plan } = expected
    if (!plan.ok) {
      const key = plan.problems[0]?.reason === 'syntax' ? 'project.convert.syntax' : 'project.convert.missing'
      await infoDialog(t('project.convert.title'), t(key, { file: entry }))
      return false
    }
    const answer = await openDialog({
      title: t('project.convert.title'),
      body: h(ConvertPreview, { plan, entry, createManifest: expected.manifestWritten }),
      ...(plan.moved.length ? { submit: 'project.convert.submit' as const } : { info: true }),
    })
    if (!answer || plan.moved.length === 0) return false
    try {
      const outcome = await convertToClassFiles({
        fs: workspace.fs, project: name, entry, settings, expected,
        record: history ? (texts) => history.record(texts, 'before-split') : undefined,
      })
      if (!outcome.undo) return false
      let undo = false
      await openDialog({
        title: t('project.convert.title'),
        message: t(history ? 'project.convert.done' : 'project.convert.doneWithoutHistory', { count: outcome.moved.length }),
        info: true,
        extra: [{
          label: t('project.convert.undo'),
          close: true,
          onClick: () => { undo = true },
        }],
      })
      if (undo) {
        try {
          await outcome.undo()
        } catch (error) {
          const message = error instanceof ConversionChanged
            ? t('project.convert.undoChanged')
            : t('project.convert.undoFailed', { reason: error instanceof Error ? error.message : String(error) })
          await infoDialog(t('dialog.error'), message)
          return true
        }
        await infoDialog(t('project.convert.title'), t('project.convert.undone'))
        return false
      }
      return true
    } catch (error) {
      if (!(error instanceof ConversionChanged)) throw error
      await infoDialog(t('project.convert.title'), t('project.convert.changed'))
    }
  }
}

export async function exportProjectZip(store: ProjectStore, name: string, overlay: Record<string, string> = {}): Promise<void> {
  const { fs } = await store.open(name)
  const hasManifest = Object.hasOwn(overlay, MANIFEST_FILE) || await fs.exists(MANIFEST_FILE)
  const entry = hasManifest ? undefined : (await loadSettings(fs, 'legacy', name, browserKeyValue())).entry
  download(`${name}.zip`, await exportZip(fs, overlay, entry))
}

/** Creates a project from a ZIP file; returns its name, or null on failure (the user was informed). */
export async function importProjectZip(store: ProjectStore, file: File, options: ImportOptions = {}): Promise<string | null> {
  const base = file.name.replace(/\.zip$/i, '').replace(/[\\/:*?"<>|]/g, '_')
  const name = await uniqueProjectName(store, base)
  const workspace = await store.open(name)
  let count: number
  try {
    let entry: string | undefined
    count = await importZip(workspace.fs, new Uint8Array(await file.arrayBuffer()), (path) => { entry = path })
    if (entry) {
      const kind = detectKind(await workspace.fs.list())
      if (kind !== 'project') {
        const keyValue = browserKeyValue()
        const settings = await loadSettings(workspace.fs, kind, name, keyValue)
        await saveSettings(workspace.fs, kind, name, keyValue, { ...settings, entry })
      }
    }
  } catch (error) {
    await store.remove(name).catch(() => {})
    const reason = error instanceof ZipError ? error.message : String(error)
    await infoDialog(t('dialog.error'), t('project.importFailed', { reason }))
    return null
  }
  await finishImport(workspace, name, options, count)
  return name
}

/**
 * Creates a project from a folder (picked or dropped), named like the folder; returns its name, or null on failure
 * (the user was informed). Stays silent on success, except for a hint when the folder does not look like a program.
 */
export async function importProjectFolder(store: ProjectStore, source: Promise<FolderSource> | FolderSource, options: ImportOptions = {}): Promise<string | null> {
  let name: string | null = null
  try {
    const folder = await source
    name = await uniqueProjectName(store, (folder.name ?? t('project.untitled')).replace(/[\\/:*?"<>|]/g, '_'))
    const workspace = await store.open(name)
    await importFolder(workspace.fs, folder)
    await finishImport(workspace, name, options)
    return name
  } catch (error) {
    if (name) await store.remove(name).catch(() => {})
    const reason = error instanceof FolderError ? t(`project.importReason.${error.code}`) : error instanceof Error ? error.message : String(error)
    await infoDialog(t('dialog.error'), t('project.importFolderFailed', { reason }))
    return null
  }
}

/** Several dropped folders: one project each; returns the first one made, which is the one to show. */
export async function importProjectFolders(store: ProjectStore, sources: Promise<FolderSource[]>, options: ImportOptions = {}): Promise<string | null> {
  let list: FolderSource[]
  try {
    list = await sources
  } catch (error) {
    const reason = error instanceof FolderError ? t(`project.importReason.${error.code}`) : error instanceof Error ? error.message : String(error)
    await infoDialog(t('dialog.error'), t('project.importFolderFailed', { reason }))
    return null
  }
  let first: string | null = null
  for (const source of list) {
    const made = await importProjectFolder(store, source, options)
    first ??= made
  }
  return first
}

/**
 * Creates a project from loose files (picked, or dropped without a folder): `.py` files, pictures, sounds.
 * A single Python file becomes `main.py` (the start file); several keep their names. Returns the project's name, or null on
 * failure (the user was informed).
 */
export async function importProjectFiles(store: ProjectStore, files: readonly File[], options: ImportOptions = {}): Promise<string | null> {
  const list = files.filter((f) => !isSkipped(f.name))
  if (list.length === 0) return null
  const python = list.filter((f) => /\.py$/i.test(f.name))
  const first = (python[0] ?? list[0]) as File
  const rename = python.length === 1 && !list.some((f) => f.name === ENTRY_DEFAULT) ? python[0] : undefined
  let name: string | null = null
  try {
    name = await uniqueProjectName(store, first.name.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]/g, '_'))
    const workspace = await store.open(name)
    const source: FolderSource = {
      name: null,
      files: list.map((file) => ({
        path: file === rename ? ENTRY_DEFAULT : file.name,
        size: file.size,
        read: async () => new Uint8Array(await file.arrayBuffer()),
      })),
    }
    await importFolder(workspace.fs, source)
    await finishImport(workspace, name, options)
    return name
  } catch (error) {
    if (name) await store.remove(name).catch(() => {})
    const reason = error instanceof FolderError ? t(`project.importReason.${error.code}`) : error instanceof Error ? error.message : String(error)
    await infoDialog(t('dialog.error'), t('project.importFolderFailed', { reason }))
    return null
  }
}

/** Dropped or picked files without a folder: ZIP files become projects of their own, everything else one project. */
export async function importProjectDropped(store: ProjectStore, files: readonly File[], options: ImportOptions = {}): Promise<string | null> {
  const zips = files.filter((f) => /\.zip$/i.test(f.name))
  const rest = files.filter((f) => !/\.zip$/i.test(f.name))
  let first: string | null = null
  for (const zip of zips) {
    const made = await importProjectZip(store, zip, options)
    first ??= made
  }
  if (rest.length > 0) {
    const made = await importProjectFiles(store, rest, options)
    first ??= made
  }
  return first
}
