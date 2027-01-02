<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuSeparator,
} from 'reka-ui'
import {
  Archive,
  ArchiveRestore,
  Bell,
  Check,
  Ellipsis,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  Palette,
  Pencil,
  Plus,
  Save,
  Settings2,
  Sheet,
  SquareKanban,
  Trash2,
} from '@lucide/vue'
import { confirmTrash, trashDataset } from '@/actions'
import { useDataset } from '@/composables/useDataset'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useOpenItem } from '@/composables/useOpenItem'
import { useTitle } from '@/composables/useTitle'
import { viewOf, type Layout } from '@/composables/useView'
import { addToPage } from '@/db/pages'
import { saveAsTemplate } from '@/db/datasets'
import { update } from '@/db/repo'
import { db } from '@/db/schema'
import { useLiveQuery } from '@/composables/useLiveQuery'
import { useLibraryStore } from '@/stores/library'
import { usePromptStore } from '@/stores/prompt'
import { useSessionStore } from '@/stores/session'
import { useSnackbarStore } from '@/stores/snackbar'
import { useSyncStore } from '@/stores/sync'
import UiMenu from '@/components/ui/UiMenu.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import { iconButton, menuItem } from '@/components/ui/menu'
import DefaultRemindersDialog from '@/components/datasets/DefaultRemindersDialog.vue'
import IconColorPicker from '@/components/datasets/IconColorPicker.vue'
import PropertiesDialog from '@/components/datasets/PropertiesDialog.vue'
import AddItemSheet from '@/components/items/AddItemSheet.vue'
import ViewBody from '@/components/layouts/ViewBody.vue'
import ViewTools from '@/components/views/ViewTools.vue'
import { addItem } from '@/db/items'

/** A dataset on its own screen, in its own view, which is saved on the dataset (SPEC 8.1). */
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const library = useLibraryStore()
const prompt = usePromptStore()
const session = useSessionStore()
const snackbar = useSnackbarStore()
const sync = useSyncStore()
const phone = useMediaQuery('(max-width: 639px)')

const id = computed(() => String(route.params.id))
const data = useDataset(() => id.value)
const dataset = computed(() => data.dataset.value)
useTitle(() => dataset.value?.name)
const view = computed(() => (dataset.value ? viewOf(dataset.value) : undefined))

const top = computed(() => data.items.value.filter((i) => !i.parent_id && i.trashed_at === null))
const doneCount = computed(() => top.value.filter((i) => i.done === 1).length)
const counts = computed(() => {
  const all = t('datasets.itemCount', { count: top.value.length }, top.value.length)
  return dataset.value?.done_property_id
    ? `${all} · ${t('datasets.doneCount', { count: doneCount.value })}`
    : all
})

/** The pages that show this dataset in a block. */
const pages = useLiveQuery(
  async () => {
    const blocks = await db.blocks.where('dataset_id').equals(id.value).toArray()
    const ids = new Set(blocks.map((b) => b.page_id))
    return (await db.pages.bulkGet([...ids])).filter((p) => p && p.trashed_at === null)
  },
  [],
  id,
)

const layouts = computed(() => [
  { value: 'list', label: t('views.layouts.list'), icon: ListChecks },
  { value: 'table', label: t('views.layouts.table'), icon: Sheet },
  { value: 'board', label: t('views.layouts.board'), icon: SquareKanban },
  { value: 'gallery', label: t('views.layouts.gallery'), icon: LayoutGrid },
])
const layout = computed({
  get: () => view.value?.layout ?? 'list',
  set: (value: Layout) => {
    if (dataset.value) void update('dataset', dataset.value.id, { layout: value })
  },
})

const icon = computed({
  get: () => dataset.value?.icon ?? 'list-checks',
  set: (value) => {
    if (dataset.value) void update('dataset', dataset.value.id, { icon: value })
  },
})
const color = computed({
  get: () => dataset.value?.color ?? 'graphite',
  set: (value) => {
    if (dataset.value) void update('dataset', dataset.value.id, { color: value })
  },
})
const picking = ref(false)
const editingProperties = ref(false)
const editingReminders = ref(false)
const editingProperty = ref<string | null>(null)
function editProperty(id: string | null): void {
  editingProperty.value = id
  editingProperties.value = true
}

function updateView(fields: Record<string, unknown>): void {
  if (dataset.value) void update('dataset', dataset.value.id, fields)
}

/** New: in the list the Add row takes the title; elsewhere the new item opens. */
async function newItem(): Promise<void> {
  if (!dataset.value) return
  if (layout.value === 'list' && !phone.value) {
    list.value?.focusAdd()
    return
  }
  if (!sync.hasRoom()) return
  openItem(await addItem(dataset.value.id))
}
const adding = ref(false)

const openItem = useOpenItem()

async function rename(): Promise<void> {
  if (!dataset.value) return
  const name = await prompt.ask({
    title: t('datasets.renameTitle'),
    label: t('datasets.name'),
    value: dataset.value.name,
    confirmLabel: t('common.save'),
  })
  if (name) await update('dataset', dataset.value.id, { name })
}

async function saveTemplate(): Promise<void> {
  if (!dataset.value) return
  const name = await prompt.ask({
    title: t('datasets.saveAsTemplateTitle'),
    label: t('datasets.name'),
    value: dataset.value.name,
    confirmLabel: t('common.save'),
  })
  if (!name) return
  await saveAsTemplate(dataset.value, name)
  snackbar.show(t('datasets.templateSaved', { name }))
}

async function archive(value: boolean): Promise<void> {
  if (!dataset.value) return
  await update('dataset', dataset.value.id, { archived: value })
  snackbar.show(
    t(value ? 'datasets.archived' : 'datasets.unarchived', { name: dataset.value.name }),
  )
}

async function trash(): Promise<void> {
  if (!dataset.value) return
  const row = dataset.value
  if (!(await confirmTrash('dataset', row.name))) return
  await router.replace({ name: 'today' })
  await trashDataset(row)
}

async function addTo(pageId: string, pageName: string): Promise<void> {
  if (!dataset.value) return
  await addToPage(pageId, dataset.value.id, {
    ...viewOf(dataset.value),
    show_header: session.user?.new_block_header ?? true,
  })
  snackbar.show(t('datasets.addedToPage', { name: pageName }))
}

// The menu closes and gives focus back to its button first; the picker opens after that.
function pickIcon(): void {
  setTimeout(() => (picking.value = true))
}

const list = ref<{ focusAdd: () => void } | null>(null)
function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}
// n adds an item (SPEC 12, Keyboard).
function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key !== 'n' || typing(event.target) || document.querySelector('[role="dialog"]')) return
  event.preventDefault()
  if (phone.value) adding.value = true
  else void newItem()
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div
    v-if="dataset && view"
    class="mx-auto flex w-full max-w-[1200px] flex-col"
    data-testid="dataset-view"
  >
    <header class="flex flex-col gap-1">
      <div class="flex items-center gap-2.5">
        <IconColorPicker
          v-model:icon="icon"
          v-model:color="color"
          v-model:open="picking"
          bare
          menu-only
        />
        <h1
          class="min-w-0 truncate text-[calc(var(--type)*1.375)] leading-[1.3] font-semibold tracking-[-0.02em]"
          data-testid="dataset-title"
        >
          {{ dataset.name }}
        </h1>
        <span v-if="!phone" class="ui-meta shrink-0 pt-1 tabular-nums">{{ counts }}</span>
        <span v-if="dataset.archived" class="ui-badge">{{ $t('datasets.archivedBadge') }}</span>
        <div class="ms-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            class="ui-button ui-button--sm max-sm:hidden"
            data-testid="properties-button"
            @click="editingProperties = true"
          >
            <Settings2 :size="16" />{{ $t('properties.title') }}
          </button>
          <UiMenu
            v-if="library.pages.length"
            :label="$t('datasets.addToPage')"
            trigger-class="ui-button ui-button--sm max-sm:hidden"
            testid="add-to-page"
          >
            <template #trigger
              ><LayoutDashboard :size="16" />{{ $t('datasets.addToPage') }}</template
            >
            <DropdownMenuItem
              v-for="page in library.pages"
              :key="page.id"
              :class="menuItem"
              @select="addTo(page.id, page.name)"
            >
              {{ page.name }}
            </DropdownMenuItem>
          </UiMenu>
          <UiMenu :label="$t('datasets.menu')" :trigger-class="iconButton" testid="dataset-menu">
            <template #trigger><Ellipsis :size="20" /></template>
            <DropdownMenuItem :class="[menuItem, 'sm:hidden']" @select="editingProperties = true">
              <Settings2 :size="16" />{{ $t('properties.title') }}
            </DropdownMenuItem>
            <DropdownMenuItem :class="menuItem" @select="rename">
              <Pencil :size="16" />{{ $t('datasets.rename') }}
            </DropdownMenuItem>
            <DropdownMenuItem :class="menuItem" @select="pickIcon">
              <Palette :size="16" />{{ $t('datasets.iconAndColor') }}
            </DropdownMenuItem>
            <DropdownMenuItem
              v-if="dataset.due_property_id"
              :class="menuItem"
              data-testid="default-reminders-open"
              @select="editingReminders = true"
            >
              <Bell :size="16" />{{ $t('reminders.defaultsMenu') }}
            </DropdownMenuItem>
            <DropdownMenuCheckboxItem
              :model-value="dataset.show_count !== false"
              :class="menuItem"
              data-testid="show-count"
              @update:model-value="
                (value) => update('dataset', dataset!.id, { show_count: value === true })
              "
            >
              <span class="grid size-4 place-items-center">
                <DropdownMenuItemIndicator><Check :size="16" /></DropdownMenuItemIndicator>
              </span>
              {{ $t('datasets.showCount') }}
            </DropdownMenuCheckboxItem>
            <DropdownMenuItem :class="menuItem" @select="saveTemplate">
              <Save :size="16" />{{ $t('datasets.saveAsTemplate') }}
            </DropdownMenuItem>
            <DropdownMenuSeparator class="ui-menu-separator" />
            <DropdownMenuItem :class="menuItem" @select="archive(!dataset.archived)">
              <ArchiveRestore v-if="dataset.archived" :size="16" />
              <Archive v-else :size="16" />
              {{ $t(dataset.archived ? 'datasets.unarchive' : 'datasets.archive') }}
            </DropdownMenuItem>
            <DropdownMenuItem
              :class="[menuItem, 'text-danger']"
              data-testid="trash-dataset"
              @select="trash"
            >
              <Trash2 :size="16" />{{ $t('datasets.moveToTrash') }}
            </DropdownMenuItem>
          </UiMenu>
        </div>
      </div>
      <p v-if="phone" class="ui-meta tabular-nums">{{ counts }}</p>
      <p class="ui-meta" data-testid="on-pages">
        <template v-if="pages.length">
          {{ $t('datasets.onPages') }}
          <template v-for="(page, index) in pages" :key="page!.id">
            <template v-if="index">, </template>
            <RouterLink :to="`/page/${page!.id}`" class="text-ink underline underline-offset-2">{{
              page!.name
            }}</RouterLink>
          </template>
        </template>
        <template v-else>{{ $t('datasets.onNoPage') }}</template>
      </p>
    </header>
    <div class="mt-3.5 flex items-center gap-1 border-b border-line pb-1">
      <UiSegmented v-model="layout" :options="layouts" :label="$t('views.layout')" />
      <div class="ms-auto flex items-center gap-1">
        <ViewTools
          :data="data"
          :view="view"
          labels
          @update="updateView"
          @edit-properties="editingProperties = true"
        />
        <button
          v-if="!phone"
          type="button"
          class="ui-button ui-button--primary ui-button--sm ms-1.5"
          data-testid="new-item"
          @click="newItem"
        >
          <Plus :size="16" />{{ $t('views.table.new') }}
        </button>
      </div>
    </div>
    <div class="pt-4">
      <ViewBody
        v-model:list="list"
        :data="data"
        :view="view"
        :view-key="`dataset:${dataset.id}`"
        :open-id="(route.query.item as string | undefined) ?? null"
        @open="openItem"
        @update="updateView"
        @edit-property="editProperty"
      />
    </div>
    <button
      v-if="phone"
      type="button"
      class="fixed end-4 bottom-[calc(16px+env(safe-area-inset-bottom))] z-30 grid size-14 cursor-pointer place-items-center bg-accent text-on-accent shadow-float"
      :aria-label="$t('items.new')"
      data-testid="fab"
      @click="adding = true"
    >
      <Plus :size="26" />
    </button>
    <AddItemSheet v-model:open="adding" :dataset-id="dataset.id" />
    <DefaultRemindersDialog v-if="dataset" v-model:open="editingReminders" :dataset="dataset" />
    <PropertiesDialog
      v-model:open="editingProperties"
      v-model:editing="editingProperty"
      :data="data"
    />
  </div>
</template>
