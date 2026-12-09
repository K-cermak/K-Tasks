<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { inlineEnd, reducedMotion, useSwipe } from '@/composables/useSwipe'
import { Plus } from '@lucide/vue'
import { useCross } from '@/composables/useCross'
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
// Today counts what is due today or earlier, in danger when any of it is overdue (SPEC 12).
const due = useCross(() => 'today')
const starred = useCross(() => 'starred')
const overdue = computed(() => due.items.value.some((e) => e.item.dueDate < due.today.value))
const counts = computed<Record<string, number>>(() => ({
  today: due.items.value.length,
  starred: starred.items.value.length,
}))
const expanded = computed(() => props.compact || open.value || hovered.value)

const hovered = ref(false)
let hoverTimer: ReturnType<typeof setTimeout> | null = null

// Pages and datasets go between the two groups; pages come with milestone 5.
const groups = [
  ['today', 'upcoming', 'starred'],
  ['archive', 'trash'],
] as const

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

const isCurrent = (id: string) => route.name === 'dataset' && route.params.id === id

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
    <div v-if="compact" class="mb-2 flex h-14 items-center gap-3 px-5">
      <AppLogo />
      <span class="text-[calc(var(--type)*1.0625)] font-semibold tracking-[-0.02em]">{{
        branding.name
      }}</span>
    </div>
    <template v-for="(group, index) in groups" :key="index">
      <div class="flex flex-col py-1.5">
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
        <h2 :class="heading">{{ $t('nav.pages') }}</h2>
        <div class="flex items-center justify-between pe-3" :class="heading">
          <h2>{{ $t('nav.datasets') }}</h2>
          <!-- Only while expanded: focus coming back to it in the rail would scroll the rail sideways. -->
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
        <RouterLink
          v-for="dataset in library.active"
          :key="dataset.id"
          :to="{ name: 'dataset', params: { id: dataset.id } }"
          :class="[entry, isCurrent(dataset.id) ? activeEntry : 'text-muted']"
          :aria-current="isCurrent(dataset.id) ? 'page' : undefined"
          :data-testid="`nav-dataset-${dataset.id}`"
          @click="navigated"
        >
          <DatasetIcon :icon="dataset.icon" :color="dataset.color" />
          <span :class="[label, 'flex-1']">{{ dataset.name }}</span>
          <span
            v-if="library.open.get(dataset.id)"
            :class="[label, 'flex-none text-meta text-muted tabular-nums']"
          >
            {{ library.open.get(dataset.id) }}
          </span>
        </RouterLink>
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
