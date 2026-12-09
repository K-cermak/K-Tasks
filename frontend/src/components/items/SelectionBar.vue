<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { CircleCheck, Copy, FolderInput, PencilLine, Star, Trash2, X } from '@lucide/vue'
import { trashItems } from '@/actions'
import { useLiveQuery } from '@/composables/useLiveQuery'
import { duplicateItem, setDone } from '@/db/items'
import { update } from '@/db/repo'
import { db, type LocalItem } from '@/db/schema'
import { useSelectionStore } from '@/stores/selection'
import { useSyncStore } from '@/stores/sync'
import { iconButton } from '@/components/ui/menu'
import MoveDialog from './MoveDialog.vue'
import SetPropertyDialog from './SetPropertyDialog.vue'

/**
 * The bar of a multi-selection (SPEC 8.4): the count, Done, Star, Set property…, Move to…,
 * Duplicate and Move to trash. Escape or leaving the screen ends the selection.
 */
const selection = useSelectionStore()
const sync = useSyncStore()
const route = useRoute()

const items = useLiveQuery(
  async () => (await db.items.bulkGet(selection.ids)).filter((i): i is LocalItem => !!i),
  [] as LocalItem[],
  () => selection.ids,
)
const allDone = computed(() => items.value.length > 0 && items.value.every((i) => i.done === 1))
const allStarred = computed(() => items.value.length > 0 && items.value.every((i) => i.starred))
const oneDataset = computed(() => new Set(items.value.map((i) => i.dataset_id)).size === 1)
const moving = ref(false)
const setting = ref(false)

watch(
  () => route.path,
  () => selection.clear(),
)
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && selection.active && !document.querySelector('[role="dialog"]')) {
    selection.clear()
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

async function done(): Promise<void> {
  const value = !allDone.value
  for (const item of items.value) await setDone(item, value)
}
async function star(): Promise<void> {
  const value = !allStarred.value
  for (const item of items.value) await update('item', item.id, { starred: value })
}
async function duplicate(): Promise<void> {
  if (!sync.hasRoom()) return
  for (const item of items.value) await duplicateItem(item.id)
  selection.clear()
}
async function trash(): Promise<void> {
  const ids = items.value.map((i) => i.id)
  selection.clear()
  await trashItems(ids)
}
</script>

<template>
  <Transition
    enter-from-class="translate-y-full opacity-0"
    leave-to-class="translate-y-full opacity-0"
  >
    <div
      v-if="selection.active"
      class="fixed inset-x-0 bottom-0 z-40 flex items-center gap-0.5 overflow-x-auto border-t border-line bg-bg px-2 pt-1 pb-[max(4px,env(safe-area-inset-bottom))] shadow-float transition-[translate,opacity] duration-200 sm:start-1/2 sm:bottom-4 sm:w-max sm:-translate-x-1/2 sm:border rtl:sm:translate-x-1/2"
      role="toolbar"
      :aria-label="$t('selection.label')"
      data-testid="selection-bar"
    >
      <button
        type="button"
        :class="iconButton"
        :aria-label="$t('selection.clear')"
        :title="$t('selection.clear')"
        @click="selection.clear()"
      >
        <X :size="18" />
      </button>
      <span
        class="me-2 px-1 text-label font-medium whitespace-nowrap tabular-nums"
        data-testid="selection-count"
      >
        {{ $t('selection.count', { count: selection.ids.length }, selection.ids.length) }}
      </span>
      <button
        type="button"
        :class="iconButton"
        :aria-label="$t(allDone ? 'items.notDone' : 'items.done')"
        :title="$t(allDone ? 'items.notDone' : 'items.done')"
        data-testid="selection-done"
        @click="done"
      >
        <CircleCheck :size="18" />
      </button>
      <button
        type="button"
        :class="iconButton"
        :aria-label="$t('items.star')"
        :title="$t('items.star')"
        :aria-pressed="allStarred"
        @click="star"
      >
        <Star :size="18" :class="allStarred && 'fill-current'" />
      </button>
      <button
        type="button"
        :class="iconButton"
        :disabled="!oneDataset"
        :aria-label="$t('selection.setProperty')"
        :title="$t('selection.setProperty')"
        data-testid="selection-set"
        @click="setting = true"
      >
        <PencilLine :size="18" />
      </button>
      <button
        type="button"
        :class="iconButton"
        :aria-label="$t('items.moveTo')"
        :title="$t('items.moveTo')"
        @click="moving = true"
      >
        <FolderInput :size="18" />
      </button>
      <button
        type="button"
        :class="iconButton"
        :aria-label="$t('items.duplicate')"
        :title="$t('items.duplicate')"
        @click="duplicate"
      >
        <Copy :size="18" />
      </button>
      <button
        type="button"
        :class="[iconButton, 'text-danger']"
        :aria-label="$t('items.moveToTrash')"
        :title="$t('items.moveToTrash')"
        data-testid="selection-trash"
        @click="trash"
      >
        <Trash2 :size="18" />
      </button>
      <MoveDialog v-model:open="moving" :items="items" @moved="selection.clear()" />
      <SetPropertyDialog v-if="oneDataset" v-model:open="setting" :items="items" />
    </div>
  </Transition>
</template>
