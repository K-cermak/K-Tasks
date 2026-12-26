<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useBackDismiss } from '@/composables/useBackDismiss'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { fromStartEdge, inlineEnd, reducedMotion, useSwipe } from '@/composables/useSwipe'
import { dismissInstallHint, wantsInstallHint } from '@/pwa'
import { useSessionStore } from '@/stores/session'
import NavDrawer from '@/components/shell/NavDrawer.vue'
import PullToSync from '@/components/shell/PullToSync.vue'
import TopBar from '@/components/shell/TopBar.vue'
import ZoneBanner from '@/components/shell/ZoneBanner.vue'
import UiNotice from '@/components/ui/UiNotice.vue'
import NewDatasetDialog from '@/components/datasets/NewDatasetDialog.vue'
import ItemDetail from '@/components/items/ItemDetail.vue'
import SelectionBar from '@/components/items/SelectionBar.vue'
import ItemContextMenu from '@/components/items/ItemContextMenu.vue'
import { useLibraryStore } from '@/stores/library'
import { useSyncStore } from '@/stores/sync'

const session = useSessionStore()
const sync = useSyncStore()
const library = useLibraryStore()
const route = useRoute()
const router = useRouter()
// Below 1024 px the drawer floats over the content; below 640 px the top bar is the phone's.
const docked = useMediaQuery('(min-width: 1024px)')
const compact = computed(() => !docked.value)
const wide = useMediaQuery('(min-width: 640px)')
const phone = computed(() => !wide.value)

// The desktop rail stays as it was left, on this device; the overlay always starts closed.
const RAIL_KEY = 'rail-open'
function storedRail(): boolean {
  try {
    return localStorage.getItem(RAIL_KEY) === '1'
  } catch {
    return false
  }
}
const railOpen = ref(storedRail())
const overlayOpen = ref(false)
const drawerOpen = computed({
  get: () => (compact.value ? overlayOpen.value : railOpen.value),
  set: (open) => {
    if (compact.value) {
      overlayOpen.value = open
      return
    }
    railOpen.value = open
    try {
      localStorage.setItem(RAIL_KEY, open ? '1' : '0')
    } catch {
      // Unavailable storage (private mode) only means the rail is not remembered.
    }
  },
})
useBackDismiss(
  () => compact.value && overlayOpen.value,
  () => (overlayOpen.value = false),
)
// A swipe from the edge opens the overlay drawer, which follows the finger (SPEC 12, Shell). The
// very edge belongs to the browser's or the system's back gesture outside the iOS Home Screen
// app, so the swipe may start a little inside it.
const DRAWER_PX = 280
const EDGE_PX = 48
const drawerPull = ref<number | null>(null)
function layerOpen(): boolean {
  return (
    'dragging' in document.documentElement.dataset ||
    !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')
  )
}
useSwipe({
  start: (x) => compact.value && !overlayOpen.value && !layerOpen() && fromStartEdge(x) <= EDGE_PX,
  allowed: () => !layerOpen(),
  direction: inlineEnd,
  threshold: () => DRAWER_PX / 3,
  move: (distance) => {
    if (!reducedMotion()) drawerPull.value = Math.min(1, distance / DRAWER_PX)
  },
  end: (commit) => {
    drawerPull.value = null
    if (commit) overlayOpen.value = true
  },
})
const installHint = ref(wantsInstallHint())

function closeInstallHint(): void {
  dismissInstallHint()
  installHint.value = false
}
// The open item (SPEC 8.4) is in the URL, so Back closes it: beside the content from 1024 px,
// over it below that, and full screen on phones.
const itemId = computed(() => (typeof route.query.item === 'string' ? route.query.item : null))
const WIDTH_KEY = 'detail-width'
function storedWidth(): number {
  try {
    return Number(localStorage.getItem(WIDTH_KEY)) || 420
  } catch {
    return 420
  }
}
const detailWidth = ref(storedWidth())
watch(detailWidth, (value) => {
  try {
    localStorage.setItem(WIDTH_KEY, String(value))
  } catch {
    // Unavailable storage only means the width is not remembered.
  }
})
function closeItem(): void {
  const { item: _item, ...query } = route.query
  // Opened inside the app, the item goes the way it came; a link straight to it leaves the screen.
  if (window.history.state?.back) router.back()
  else void router.replace({ query })
}

const topBar = ref<{ focusSearch: () => void } | null>(null)

function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

// Keyboard shortcuts (SPEC 12): / for search.
function onKeydown(event: KeyboardEvent): void {
  if (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    typing(event.target)
  )
    return
  if (event.key === '/') {
    event.preventDefault()
    topBar.value?.focusSearch()
  }
  if (event.key === 'Escape' && itemId.value && !layerOpen()) closeItem()
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <TopBar
    ref="topBar"
    :compact="compact"
    :phone="phone"
    :drawer-open="drawerOpen"
    @menu="drawerOpen = !drawerOpen"
  />
  <NavDrawer v-model:open="drawerOpen" :compact="compact" :pull="drawerPull" />
  <main
    class="flex flex-col gap-6 px-4 pt-6 pb-28 transition-[margin] duration-200 ease-out motion-reduce:transition-none sm:px-6"
    :class="!compact && (drawerOpen ? 'ms-[280px]' : 'ms-[72px]')"
    :style="itemId && docked ? { marginInlineEnd: `${detailWidth}px` } : undefined"
  >
    <UiNotice v-if="session.expired" tone="warning" class="mx-auto w-full max-w-[600px]">
      {{ $t('sync.signInAgain') }}
      <RouterLink to="/login" class="font-medium text-accent">{{ $t('login.submit') }}</RouterLink>
    </UiNotice>
    <UiNotice
      v-if="installHint"
      tone="info"
      class="mx-auto w-full max-w-[600px]"
      data-testid="install-hint"
    >
      <p>{{ $t('pwa.installHint') }}</p>
      <button
        type="button"
        class="ui-hit mt-1 cursor-pointer font-medium text-accent"
        @click="closeInstallHint"
      >
        {{ $t('pwa.dismiss') }}
      </button>
    </UiNotice>
    <ZoneBanner />
    <UiNotice
      v-if="sync.storageFull"
      tone="warning"
      class="mx-auto w-full max-w-[600px]"
      data-testid="storage-full"
    >
      {{ $t('storage.fullNotice') }}
      <RouterLink to="/settings/storage" class="font-medium text-accent">
        {{ $t('storage.details') }}
      </RouterLink>
    </UiNotice>
    <UiNotice v-if="sync.rejected > 0" tone="error" class="mx-auto w-full max-w-[600px]">
      {{ $t('sync.rejected', { count: sync.rejected }, sync.rejected) }}
    </UiNotice>
    <RouterView />
  </main>
  <template v-if="itemId">
    <div
      v-if="compact && wide"
      class="fixed inset-0 z-40 animate-fade bg-scrim"
      data-testid="detail-scrim"
      @click="closeItem"
    />
    <!-- Its own background: iOS Safari tints the area under its toolbar from a fixed element at the
         bottom, and a transparent one leaves it white in the dark theme. -->
    <div
      class="fixed end-0 bottom-0 border-line bg-bg"
      :class="
        docked
          ? 'top-[calc(64px+env(safe-area-inset-top))] z-20 border-s'
          : wide
            ? 'top-0 z-40 w-[min(480px,100%)] border-s pt-[env(safe-area-inset-top)] shadow-float'
            : 'start-0 top-0 z-40 pt-[env(safe-area-inset-top)]'
      "
      :style="docked ? { width: `${detailWidth}px` } : undefined"
    >
      <ItemDetail :key="itemId" v-model:width="detailWidth" :item-id="itemId" @close="closeItem" />
    </div>
  </template>
  <NewDatasetDialog v-model:open="library.creating" />
  <SelectionBar />
  <ItemContextMenu />
  <PullToSync :disabled="(compact && drawerOpen) || drawerPull !== null" />
</template>
