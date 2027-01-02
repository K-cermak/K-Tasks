/**
 * Actions that offer Undo in the snackbar (SPEC 12, Shell): their ops wait on the device while the
 * snackbar shows, and Undo takes everything back (db/undo.ts).
 */
import { i18n } from '@/i18n'
import { moveItem, trashItem } from '@/db/items'
import { purge, update } from '@/db/repo'
import type { LocalDataset, LocalOption, LocalPage, LocalProperty } from '@/db/schema'
import { undoable } from '@/db/undo'
import { useConfirmStore } from '@/stores/confirm'
import { useSnackbarStore } from '@/stores/snackbar'

/** Runs an action whose ops wait while the snackbar offers Undo. */
export async function withUndo(text: string, action: () => Promise<unknown>): Promise<void> {
  const { t } = i18n.global
  const snackbar = useSnackbarStore()
  const handle = await undoable(action)
  snackbar.show(text, {
    label: t('common.undo'),
    run: async () => {
      if (!(await handle.undo())) snackbar.show(t('undo.tooLate'))
    },
  })
}

export function trashItems(ids: string[]): Promise<void> {
  const { t } = i18n.global
  return withUndo(t('items.trashed', { count: ids.length }, ids.length), async () => {
    for (const id of ids) await trashItem(id)
  })
}

export function moveItems(ids: string[], target: LocalDataset): Promise<void> {
  const { t } = i18n.global
  return withUndo(
    t('items.moved', { count: ids.length, name: target.name }, ids.length),
    async () => {
      for (const id of ids) await moveItem(id, target.id)
    },
  )
}

/** Asked before a whole dataset or page goes to the trash; items go without asking (SPEC 12). */
export function confirmTrash(kind: 'dataset' | 'page', name: string): Promise<boolean> {
  const { t } = i18n.global
  return useConfirmStore().ask({
    title: t('trash.moveTitle', { name }),
    message: t(kind === 'dataset' ? 'trash.moveDataset' : 'trash.movePage'),
    confirmLabel: t('datasets.moveToTrash'),
    danger: true,
  })
}

/** Asked before a text block with something in it is removed, as no trash keeps blocks (SPEC 7.2). */
export function confirmRemoveText(): Promise<boolean> {
  const { t } = i18n.global
  return useConfirmStore().ask({
    title: t('pages.removeTextTitle'),
    message: t('pages.removeTextMessage'),
    confirmLabel: t('pages.remove'),
    danger: true,
  })
}

export function trashDataset(dataset: LocalDataset): Promise<void> {
  const { t } = i18n.global
  return withUndo(t('datasets.trashed', { name: dataset.name }), () =>
    update('dataset', dataset.id, { trashed_at: Date.now() }),
  )
}

export function deleteProperty(property: LocalProperty): Promise<void> {
  const { t } = i18n.global
  return withUndo(t('properties.deleted', { name: property.name }), () =>
    purge('property', property.id),
  )
}

export function deleteOption(option: LocalOption): Promise<void> {
  const { t } = i18n.global
  return withUndo(t('properties.optionDeleted', { name: option.name }), () =>
    purge('option', option.id),
  )
}

export function trashPage(page: LocalPage): Promise<void> {
  const { t } = i18n.global
  return withUndo(t('pages.trashed', { name: page.name }), () =>
    update('page', page.id, { trashed_at: Date.now() }),
  )
}
