<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { inlineEnd, reducedMotion, useSwipe } from '@/composables/useSwipe'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { VueDraggable } from 'vue-draggable-plus'
import { ChevronDown, House, Plus } from '@lucide/vue'
import { insertKeys } from '@/db/positions'
import { create, update } from '@/db/repo'
import type { LocalDataset, LocalPage } from '@/db/schema'
import { usePromptStore } from '@/stores/prompt'
import { useSessionStore } from '@/stores/session'
import { isOverdue, useCross } from '@/composables/useCross'
import { screens } from '@/screens'
import { useLibraryStore } from '@/stores/library'
import { useSyncStore } from '@/stores/sync'
import AppLogo from '@/components/AppLogo.vue'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'
import StorageUsage from '@/components/StorageUsage.vue'
import branding from '@branding'

/**
 * Desktop: an icon rail that expands on hover or with the menu button. Below 1024 px: an overlay
 * opened with the menu button or an edge swipe (SPEC 12, Shell).
 */
const props = defineProps<{
  compact: boolean
  /** How far a swipe from the screen's edge has pulled the overlay open, from 0 to 1. */
  pull?: number | null
}>()
const open = defineModel<boolean>('open', { required: true })

const route = useRoute()
const sync = useSyncStore()
const library = useLibraryStore()
const session = useSessionStore()
const prompt = usePromptStore()
const router = useRouter()
const { t } = useI18n()
// Today counts what is due today or earlier, in danger when any of it is overdue (SPEC 12).
const due = useCross(() => 'today')
const starred = useCross(() => 'starred')
const overdue = computed(() => due.items.value.some((e) => isOverdue(e, due.today.value)))
const counts = computed<Record<string, number>>(() => ({
  today: due.items.value.length,
  starred: starred.items.value.length,
}))
const expanded = computed(() => props.compact || open.value || hovered.value)

const hovered = ref(false)
let hoverTimer: ReturnType<typeof setTimeout> | null = null

// Pages and datasets go between the two groups. The profile can leave out screens of the first one
// (SPEC 12); a profile cached before that setting existed has no list.
const groups = computed(() => [
  (['today', 'upcoming', 'starred'] as const).filter(
    (name) => !session.user?.hidden_screens?.includes(name),
  ),
  ['archive', 'trash'],
])

function createDataset(): void {
  navigated()
  library.creating = true
}

// A short delay keeps the rail from flickering open when the pointer only passes over it.
function enter(): void {
  hoverTimer = setTimeout(() => (hovered.value = true), 150)
}
function leave(): void {
  if (hoverTimer) clearTimeout(hoverTimer)
  hovered.value = false
}
const entry =
  'ui-press flex min-h-12 shrink-0 items-center gap-6 px-6 whitespace-nowrap transition-[color,background-color,box-shadow] duration-150 hover:bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))]'
const activeEntry = 'bg-[color-mix(in_srgb,var(--ink)_8%,var(--bg))] font-medium text-ink'
const label = computed(() => [
  'min-w-0 truncate transition-opacity duration-150',
  !expanded.value && 'opacity-0',
])
const heading = computed(() => [
  'flex h-8 shrink-0 items-center px-6 text-meta font-medium tracking-[0.06em] whitespace-nowrap text-muted uppercase transition-opacity duration-150',
  !expanded.value && 'opacity-0',
])

const isCurrent = (name: string, id: string) => route.name === name && route.params.id === id

// Local copies for dragging; the order is written as one position per moved entry (SPEC 4.6).
const pageList = ref<LocalPage[]>([])
const datasetList = ref<LocalDataset[]>([])
watch(
  () => library.pages.filter((p) => !p.archived),
  (v) => (pageList.value = [...v]),
  { immediate: true },
)
watch(
  () => library.active,
  (v) => (datasetList.value = [...v]),
  { immediate: true },
)
async function reorder(
  entity: 'page' | 'dataset',
  list: { id: string; position: string }[],
  event: { oldIndex?: number; newIndex?: number },
): Promise<void> {
  const { oldIndex, newIndex } = event
  const moved = newIndex === undefined ? undefined : list[newIndex]
  if (!moved || oldIndex === newIndex || newIndex === undefined) return
  const others = list.filter((e) => e.id !== moved.id).map((e) => e.position)
  await update(entity, moved.id, { position: insertKeys(others, newIndex)[0] })
}

async function createPage(): Promise<void> {
  navigated()
  const name = await prompt.ask({
    title: t('pages.new'),
    label: t('pages.name'),
    value: '',
    confirmLabel: t('datasets.create'),
  })
  if (!name) return
  const positions = library.pages.map((p) => p.position).sort()
  const id = await create('page', { name, position: insertKeys(positions, positions.length)[0] })
  library.sections.expand('pages')
  await router.push({ name: 'page', params: { id } })
}

function navigated(): void {
  if (props.compact) open.value = false
}

// A swipe back towards the edge, on the drawer or beside it, closes it, following the finger.
const WIDTH_PX = 280
const nav = ref<HTMLElement | null>(null)
const scrim = ref<HTMLElement | null>(null)
const push = ref<number | null>(null)
useSwipe({
  start: (_x, _y, target) =>
    props.compact &&
    open.value &&
    target instanceof Node &&
    (!!nav.value?.contains(target) || !!scrim.value?.contains(target)),
  direction: () => (inlineEnd() === 1 ? -1 : 1),
  threshold: () => WIDTH_PX / 3,
  move: (distance) => {
    if (!reducedMotion()) push.value = Math.max(0, 1 - distance / WIDTH_PX)
  },
  end: (commit) => {
    push.value = null
    if (commit) open.value = false
  },
})
// Where the drawer stands while a finger moves it, from 0 (closed) to 1 (open).
const following = computed(() => (props.compact ? (push.value ?? props.pull ?? null) : null))
// A scrim that followed the finger must not start its fade-in over once the finger lets go.
const followed = ref(false)
watch([following, open], ([value, isOpen]) => {
  if (value !== null) followed.value = true
  else if (!isOpen) followed.value = false
})
const scrimStyle = computed(() =>
  following.value === null
    ? followed.value
      ? { animation: 'none' }
      : undefined
    : { opacity: following.value, animation: 'none' },
)
const followStyle = computed(() =>
  following.value === null
    ? undefined
    : { translate: `${(following.value - 1) * 100 * inlineEnd()}% 0`, transition: 'none' },
)
</script>

<template>
  <Transition
    leave-active-class="transition-opacity duration-200 ease-out"
    leave-to-class="opacity-0"
  >
    <div
      v-if="compact && (open || following !== null)"
      ref="scrim"
      class="fixed inset-0 z-30 animate-fade bg-scrim"
      :class="following === null && 'transition-opacity duration-200 ease-out'"
      :style="scrimStyle"
      data-testid="drawer-scrim"
      @click="open = false"
    />
  </Transition>
  <!-- Tailwind 4 moves elements with the translate property, not transform. -->
  <nav
    ref="nav"
    :aria-label="$t('nav.label')"
    class="fixed start-0 bottom-0 z-30 flex flex-col overflow-x-hidden overflow-y-auto bg-bg py-2 transition-[width,translate] duration-200 ease-out motion-reduce:transition-none"
    :class="
      compact
        ? [
            'top-0 w-[280px] border-e border-line pt-[max(8px,env(safe-area-inset-top))]',
            open ? 'translate-x-0 shadow-float' : '-translate-x-full rtl:translate-x-full',
          ]
        : [
            'top-[calc(64px+env(safe-area-inset-top))]',
            open || hovered ? 'w-[280px]' : 'w-[72px]',
            hovered && !open && 'border-e border-line shadow-float',
          ]
    "
    :style="followStyle"
    data-testid="drawer"
    @pointerenter="!compact && enter()"
    @pointerleave="!compact && leave()"
  >
    <RouterLink
      v-if="compact"
      :to="session.homeRoute"
      class="mb-2 flex h-14 items-center gap-3 px-5"
      data-testid="drawer-logo"
      @click="navigated"
    >
      <AppLogo />
      <span class="text-[calc(var(--type)*1.0625)] font-semibold tracking-[-0.02em]">{{
        branding.name
      }}</span>
    </RouterLink>
    <template v-for="(group, index) in groups" :key="index">
      <div v-if="group.length" class="flex flex-col py-1.5" :class="index > 0 && 'mt-4'">
        <RouterLink
          v-for="name in group"
          :key="name"
          :to="{ name }"
          :class="[entry, route.name === name ? activeEntry : 'text-muted']"
          :aria-current="route.name === name ? 'page' : undefined"
          :data-testid="`nav-${name}`"
          @click="navigated"
        >
          <component :is="screens[name]!.icon" :size="20" class="shrink-0" />
          <span :class="[label, 'flex-1']">{{ $t(screens[name]!.title) }}</span>
          <span
            v-if="counts[name]"
            :class="[
              label,
              'flex-none text-meta tabular-nums',
              name === 'today' && overdue ? 'text-danger' : 'text-muted',
            ]"
            :data-testid="`count-${name}`"
          >
            {{ counts[name] }}
          </span>
        </RouterLink>
      </div>
      <div v-if="index === 0" class="flex flex-col py-1.5">
        <div class="flex items-center justify-between pe-3" :class="heading">
          <h2>
            <!-- Disabled in the rail, where the heading is invisible and must not take focus. -->
            <button
              type="button"
              class="ui-disclosure ui-hit uppercase"
              :aria-expanded="!library.sections.has('pages')"
              :disabled="!expanded"
              data-testid="toggle-pages"
              @click="library.sections.toggle('pages')"
            >
              <ChevronDown class="ui-disclosure__icon" />
              {{ $t('nav.pages') }}
            </button>
          </h2>
          <!-- Only while expanded: focus coming back to it in the rail would scroll the rail sideways. -->
          <button
            v-if="expanded"
            type="button"
            class="ui-icon-button size-7 normal-case"
            :aria-label="$t('pages.new')"
            :title="$t('pages.new')"
            data-testid="new-page-button"
            @click="createPage"
          >
            <Plus :size="16" />
          </button>
        </div>
        <VueDraggable
          v-if="!library.sections.has('pages')"
          v-model="pageList"
          :animation="150"
          :force-fallback="true"
          :fallback-tolerance="5"
          :delay="400"
          :delay-on-touch-only="true"
          ghost-class="opacity-30"
          @end="(e) => reorder('page', pageList, e)"
        >
          <RouterLink
            v-for="page in pageList"
            :key="page.id"
            :to="{ name: 'page', params: { id: page.id } }"
            :class="[entry, isCurrent('page', page.id) ? activeEntry : 'text-muted']"
            :aria-current="isCurrent('page', page.id) ? 'page' : undefined"
            :data-testid="`nav-page-${page.name}`"
            @click="navigated"
          >
            <DatasetIcon :icon="page.icon" :color="page.color" fallback="layout-dashboard" />
            <span :class="[label, 'flex-1']">{{ page.name }}</span>
            <House
              v-if="session.user?.home_page_id === page.id"
              :size="13"
              :class="[label, 'flex-none text-muted']"
              :aria-label="$t('pages.home')"
            />
          </RouterLink>
        </VueDraggable>
        <div class="mt-4 flex items-center justify-between pe-3" :class="heading">
          <h2>
            <!-- Disabled in the rail, where the heading is invisible and must not take focus. -->
            <button
              type="button"
              class="ui-disclosure ui-hit uppercase"
              :aria-expanded="!library.sections.has('datasets')"
              :disabled="!expanded"
              data-testid="toggle-datasets"
              @click="library.sections.toggle('datasets')"
            >
              <ChevronDown class="ui-disclosure__icon" />
              {{ $t('nav.datasets') }}
            </button>
          </h2>
          <button
            v-if="expanded"
            type="button"
            class="ui-icon-button size-7 normal-case"
            :aria-label="$t('datasets.new')"
            :title="$t('datasets.new')"
            data-testid="new-dataset-button"
            @click="createDataset"
          >
            <Plus :size="16" />
          </button>
        </div>
        <VueDraggable
          v-if="!library.sections.has('datasets')"
          v-model="datasetList"
          :animation="150"
          :force-fallback="true"
          :fallback-tolerance="5"
          :delay="400"
          :delay-on-touch-only="true"
          ghost-class="opacity-30"
          @end="(e) => reorder('dataset', datasetList, e)"
        >
          <RouterLink
            v-for="dataset in datasetList"
            :key="dataset.id"
            :to="{ name: 'dataset', params: { id: dataset.id } }"
            :class="[entry, isCurrent('dataset', dataset.id) ? activeEntry : 'text-muted']"
            :aria-current="isCurrent('dataset', dataset.id) ? 'page' : undefined"
            :data-testid="`nav-dataset-${dataset.id}`"
            @click="navigated"
          >
            <DatasetIcon :icon="dataset.icon" :color="dataset.color" />
            <span :class="[label, 'flex-1']">{{ dataset.name }}</span>
            <span
              v-if="dataset.show_count !== false && library.open.get(dataset.id)"
              :class="[label, 'flex-none text-meta text-muted tabular-nums']"
              data-testid="dataset-count"
            >
              {{ library.open.get(dataset.id) }}
            </span>
          </RouterLink>
        </VueDraggable>
      </div>
    </template>
    <!-- A fixed width keeps the text from wrapping while the rail animates open. -->
    <RouterLink
      v-if="sync.storage"
      to="/settings/storage"
      class="mt-auto flex w-[280px] shrink-0 flex-col gap-1 border-t border-line px-6 pt-4 pb-[max(12px,env(safe-area-inset-bottom))] text-label text-muted transition-[opacity,visibility] duration-150 hover:text-ink"
      :class="!expanded && 'invisible opacity-0'"
      data-testid="drawer-storage"
      @click="navigated"
    >
      <span>{{ $t('storage.title') }}</span>
      <StorageUsage :storage="sync.storage" />
    </RouterLink>
  </nav>
</template>
