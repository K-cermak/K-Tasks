<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { DropdownMenuItem, DropdownMenuSeparator } from 'reka-ui'
import { ArrowLeft, Copy, Ellipsis, FolderInput, Plus, Star, Trash2, Undo2, X } from '@lucide/vue'
import { trashItems } from '@/actions'
import { byPosition, useDataset, useToday } from '@/composables/useDataset'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { useLiveQuery } from '@/composables/useLiveQuery'
import { formatMoment } from '@/display'
import { addItem, duplicateItem, restoreItem, setDone } from '@/db/items'
import { update } from '@/db/repo'
import { addProperty } from '@/db/datasets'
import type { RichNode } from '@/db/richtext'
import { db } from '@/db/schema'
import type { Reminder } from '@/reminders'
import { useSyncStore } from '@/stores/sync'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiMenu from '@/components/ui/UiMenu.vue'
import { iconButton, menuItem } from '@/components/ui/menu'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'
import PropertiesDialog from '@/components/datasets/PropertiesDialog.vue'
import { TYPE_ICONS } from '@/components/datasets/propertyTypes'
import AttachmentList from './AttachmentList.vue'
import MoveDialog from './MoveDialog.vue'
import ReminderField from './ReminderField.vue'
import NotesEditor from './NotesEditor.vue'
import ValueEditor from './ValueEditor.vue'
import ValueView from './ValueView.vue'

/**
 * The open item (SPEC 8.4): done, title and star; every property, editable in place; subtasks;
 * notes; attachments; created and edited; a menu with Move to…, Duplicate and Move to trash. Its place on the
 * screen is the shell's business.
 */
const props = defineProps<{ itemId: string }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const sync = useSyncStore()
const today = useToday()

const item = useLiveQuery(
  () => db.items.get(props.itemId),
  undefined,
  () => props.itemId,
)
const data = useDataset(() => item.value?.dataset_id)
const dataset = computed(() => data.dataset.value)
const parent = useLiveQuery(
  () => (item.value?.parent_id ? db.items.get(item.value.parent_id) : undefined),
  undefined,
  () => item.value?.parent_id,
)
const trashed = computed(() => item.value?.trashed_at != null || dataset.value?.trashed_at != null)

const doneProperty = computed(() =>
  data.properties.value.find((p) => p.id === dataset.value?.done_property_id),
)
/** A checkbox with the done role is the checkbox in front of the title, not a row of its own. */
const rows = computed(() =>
  data.properties.value.filter((p) => !(p.id === doneProperty.value?.id && p.type === 'checkbox')),
)
const dueValue = computed(() => {
  const value = item.value?.values[dataset.value?.due_property_id ?? '']
  return value && typeof value === 'object' && 'start' in value
    ? (value as { start: string })
    : null
})
const subtasks = computed(() =>
  data.items.value
    .filter((i) => i.parent_id === props.itemId && i.trashed_at === null)
    .sort(byPosition),
)

// Title, saved as typed.
const title = ref('')
let titleFocused = false
function setTitleFocus(value: boolean): void {
  titleFocused = value
  if (!value) titleSave.flush()
}
const titleSave = useDebouncedSave(async () => {
  if (item.value && title.value !== item.value.title) {
    await update('item', item.value.id, { title: title.value })
  }
})
watch(
  () => item.value?.title,
  (value) => {
    if (!titleFocused && !titleSave.pending()) title.value = value ?? ''
  },
  { immediate: true },
)

const newSubtask = ref('')
async function addSubtask(): Promise<void> {
  const text = newSubtask.value.trim()
  if (!text || !item.value || !sync.hasRoom()) return
  newSubtask.value = ''
  await addItem(item.value.dataset_id, { title: text, parentId: item.value.id })
}

function openItem(id: string): void {
  void router.push({ query: { ...route.query, item: id } })
}

const moving = ref(false)
const editingProperties = ref(false)
const newProperty = ref<string | null>(null)

async function duplicate(): Promise<void> {
  if (!item.value || !sync.hasRoom()) return
  openItem(await duplicateItem(item.value.id))
}

async function trash(): Promise<void> {
  if (!item.value) return
  const id = item.value.id
  emit('close')
  await trashItems([id])
}

async function addPropertyRow(): Promise<void> {
  if (!dataset.value) return
  newProperty.value = await addProperty(
    dataset.value.id,
    { name: t('properties.newProperty'), type: 'text' },
    [
      t('properties.status.notStarted'),
      t('properties.status.inProgress'),
      t('properties.status.done'),
    ],
  )
  editingProperties.value = true
}

const width = defineModel<number>('width', { default: 420 })
const MIN = 320
const MAX = 720
let startX = 0
let startWidth = 0
function onResizeStart(event: PointerEvent): void {
  startX = event.clientX
  startWidth = width.value
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
}
function onResizeMove(event: PointerEvent): void {
  if (!(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) return
  const rtl = document.documentElement.dir === 'rtl'
  const delta = rtl ? event.clientX - startX : startX - event.clientX
  width.value = Math.round(Math.min(MAX, Math.max(MIN, startWidth + delta)))
}
</script>

<template>
  <aside
    v-if="item"
    class="flex h-full flex-col overflow-y-auto bg-bg"
    :aria-label="$t('items.detail')"
    data-testid="item-detail"
  >
    <div
      class="absolute inset-y-0 -start-1 z-10 w-2 cursor-col-resize max-lg:hidden"
      :aria-label="$t('items.resize')"
      role="separator"
      aria-orientation="vertical"
      @pointerdown="onResizeStart"
      @pointermove="onResizeMove"
    />
    <div
      class="sticky top-0 z-[2] flex h-[52px] shrink-0 items-center gap-1 border-b border-line bg-bg ps-2 pe-2 sm:ps-4"
    >
      <button
        type="button"
        :class="[iconButton, 'sm:hidden']"
        :aria-label="$t('common.back')"
        data-testid="detail-back"
        @click="emit('close')"
      >
        <ArrowLeft :size="20" />
      </button>
      <div class="flex min-w-0 flex-1 items-center gap-1.5 text-meta text-muted">
        <RouterLink
          v-if="dataset"
          :to="{ name: 'dataset', params: { id: dataset.id } }"
          class="flex min-w-0 items-center gap-1.5 hover:text-ink"
        >
          <DatasetIcon :icon="dataset.icon" :color="dataset.color" :size="13" />
          <span class="truncate">{{ dataset.name }}</span>
        </RouterLink>
        <template v-if="parent">
          <span>/</span>
          <button
            type="button"
            class="min-w-0 cursor-pointer truncate hover:text-ink"
            @click="openItem(parent.id)"
          >
            {{ parent.title || $t('items.untitled') }}
          </button>
        </template>
      </div>
      <UiMenu :label="$t('items.menu')" :trigger-class="iconButton" testid="item-menu">
        <template #trigger><Ellipsis :size="18" /></template>
        <template v-if="item.trashed_at !== null">
          <DropdownMenuItem :class="menuItem" @select="restoreItem(item.id)">
            <Undo2 :size="16" />{{ $t('trash.restore') }}
          </DropdownMenuItem>
        </template>
        <template v-else>
          <DropdownMenuItem :class="menuItem" data-testid="move-item" @select="moving = true">
            <FolderInput :size="16" />{{ $t('items.moveTo') }}
          </DropdownMenuItem>
          <DropdownMenuItem :class="menuItem" data-testid="duplicate-item" @select="duplicate">
            <Copy :size="16" />{{ $t('items.duplicate') }}
          </DropdownMenuItem>
          <DropdownMenuSeparator class="ui-menu-separator" />
          <DropdownMenuItem
            :class="[menuItem, 'text-danger']"
            data-testid="trash-item"
            @select="trash"
          >
            <Trash2 :size="16" />{{ $t('items.moveToTrash') }}
          </DropdownMenuItem>
        </template>
      </UiMenu>
      <button
        type="button"
        :class="[iconButton, 'max-sm:hidden']"
        :aria-label="$t('common.close')"
        :title="$t('common.close')"
        data-testid="detail-close"
        @click="emit('close')"
      >
        <X :size="18" />
      </button>
    </div>

    <div
      v-if="item.conflict_of"
      class="mx-5 mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] px-3 py-2 text-label"
      data-testid="conflict"
    >
      <span class="flex-1">{{ $t('items.conflictCopy') }}</span>
      <button
        type="button"
        class="ui-hit cursor-pointer font-medium text-accent"
        @click="openItem(item.conflict_of)"
      >
        {{ $t('items.openOriginal') }}
      </button>
      <button
        type="button"
        class="ui-hit cursor-pointer font-medium text-accent"
        @click="update('item', item.id, { conflict_of: null })"
      >
        {{ $t('items.dismissConflict') }}
      </button>
    </div>

    <div class="flex items-start gap-3 px-5 pt-[18px] pb-1.5">
      <UiCheckbox
        v-if="doneProperty"
        class="ui-hit mt-[5px]"
        :model-value="item.done === 1"
        :disabled="trashed"
        :aria-label="$t('items.done')"
        data-testid="detail-done"
        @update:model-value="(value) => setDone(item!, value === true)"
      />
      <textarea
        v-model="title"
        class="field-sizing-content min-w-0 flex-1 resize-none bg-transparent text-[calc(var(--type)*1.25)] leading-[1.3] font-semibold tracking-[-0.02em] outline-none placeholder:text-faint"
        rows="1"
        :readonly="trashed"
        :placeholder="$t('items.untitled')"
        :aria-label="$t('items.title')"
        maxlength="1000"
        data-testid="detail-title"
        @input="titleSave.schedule"
        @focus="setTitleFocus(true)"
        @blur="setTitleFocus(false)"
        @keydown.enter.prevent="($event.target as HTMLTextAreaElement).blur()"
      />
      <button
        type="button"
        class="ui-hit grid size-8 shrink-0 cursor-pointer place-items-center"
        :class="item.starred ? 'text-ink' : 'text-faint'"
        :aria-label="$t('items.star')"
        :aria-pressed="item.starred"
        :disabled="trashed"
        data-testid="detail-star"
        @click="update('item', item.id, { starred: !item.starred })"
      >
        <Star :size="18" :class="item.starred && 'fill-current'" />
      </button>
    </div>

    <dl
      class="grid grid-cols-[minmax(96px,128px)_1fr] items-center gap-x-3 gap-y-0.5 px-5 pt-2 pb-3"
    >
      <template v-for="property in rows" :key="property.id">
        <dt class="flex min-h-9 items-center gap-2 self-start text-label text-muted">
          <component :is="TYPE_ICONS[property.type]" :size="15" class="shrink-0" />
          <span class="truncate">{{ property.name }}</span>
        </dt>
        <dd
          class="-ms-2 flex min-h-9 min-w-0 flex-col justify-center px-2 py-1 hover:bg-[color-mix(in_srgb,var(--ink)_4%,var(--bg))]"
        >
          <ValueEditor
            :property="property"
            :item="item"
            :options="data.optionsOf.value.get(property.id) ?? []"
            :readonly="trashed"
          />
          <ReminderField
            v-if="property.id === dataset?.due_property_id && dueValue"
            class="mt-0.5"
            :model-value="item.reminders as Reminder[]"
            :timed="dueValue.start.length > 10"
            :readonly="trashed"
            @update:model-value="(reminders) => update('item', item!.id, { reminders })"
          />
        </dd>
      </template>
    </dl>
    <button
      v-if="!trashed"
      type="button"
      class="mx-5 -mt-2 mb-3 flex min-h-9 cursor-pointer items-center gap-2 self-start text-label text-muted hover:text-ink"
      data-testid="detail-add-property"
      @click="addPropertyRow"
    >
      <Plus :size="15" />{{ $t('properties.add') }}
    </button>

    <section v-if="!item.parent_id" class="border-t border-line px-5 py-3.5" data-testid="subtasks">
      <h3 class="mb-2 flex items-center gap-2 text-label font-medium text-muted">
        {{ $t('items.subtasks') }}
        <span v-if="subtasks.length" class="tabular-nums">
          {{ subtasks.filter((s) => s.done === 1).length }}/{{ subtasks.length }}
        </span>
      </h3>
      <div v-for="sub in subtasks" :key="sub.id" class="flex min-h-9 items-center gap-2.5">
        <UiCheckbox
          v-if="doneProperty"
          class="ui-hit"
          :model-value="sub.done === 1"
          :disabled="trashed"
          :aria-label="$t('items.done')"
          @update:model-value="(value) => setDone(sub, value === true)"
        />
        <button
          type="button"
          class="min-w-0 flex-1 cursor-pointer truncate text-start"
          :class="[
            sub.done === 1 && doneProperty && 'text-muted line-through',
            !sub.title && 'text-faint',
          ]"
          @click="openItem(sub.id)"
        >
          {{ sub.title || $t('items.untitled') }}
        </button>
        <ValueView
          v-if="
            dataset?.due_property_id &&
            data.properties.value.find((p) => p.id === dataset!.due_property_id)
          "
          :property="data.properties.value.find((p) => p.id === dataset!.due_property_id)!"
          :item="sub"
          :options="data.optionById.value"
          :due="sub.done !== 1"
          :today="today"
        />
      </div>
      <label v-if="!trashed" class="flex min-h-9 items-center gap-2.5 text-muted">
        <Plus :size="16" />
        <input
          v-model="newSubtask"
          class="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-muted"
          :placeholder="$t('items.addSubtask')"
          :aria-label="$t('items.addSubtask')"
          maxlength="1000"
          data-testid="add-subtask"
          @keydown.enter.prevent="addSubtask"
        />
      </label>
    </section>

    <section class="border-t border-line px-5 py-3.5">
      <h3 class="mb-2 text-label font-medium text-muted">{{ $t('items.notes') }}</h3>
      <NotesEditor
        :key="item.id"
        :item-id="item.id"
        :body="item.body as unknown as RichNode"
        :readonly="trashed"
      />
    </section>

    <AttachmentList :item-id="item.id" :readonly="trashed" />

    <p
      class="ui-meta mt-auto border-t border-line px-5 pt-3.5 pb-[max(20px,env(safe-area-inset-bottom))]"
    >
      {{ $t('items.created', { time: formatMoment(item.created_at) }) }} ·
      {{ $t('items.edited', { time: formatMoment(item.updated_at) }) }}
    </p>

    <MoveDialog v-model:open="moving" :items="[item]" @moved="emit('close')" />
    <PropertiesDialog
      v-if="dataset"
      v-model:open="editingProperties"
      v-model:editing="newProperty"
      :data="data"
    />
  </aside>
</template>
