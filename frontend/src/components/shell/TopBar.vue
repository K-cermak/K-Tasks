<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Menu, Search } from '@lucide/vue'
import AppLogo from '@/components/AppLogo.vue'
import branding from '@branding'
import { useI18n } from 'vue-i18n'
import { screens } from '@/screens'
import { useLibraryStore } from '@/stores/library'
import { useSessionStore } from '@/stores/session'
import { iconButton } from '@/components/ui/menu'
import SyncStatus from '@/components/SyncStatus.vue'
import AccountMenu from './AccountMenu.vue'
import SearchField from './SearchField.vue'
import SettingsMenu from './SettingsMenu.vue'

/** Phones get the screen's title and a search button in place of the name and the search field. */
const props = defineProps<{ compact: boolean; phone: boolean; drawerOpen: boolean }>()
const emit = defineEmits<{ menu: [] }>()
const route = useRoute()
const session = useSessionStore()
const { t } = useI18n()
const router = useRouter()
const search = ref<{ focus: () => void } | null>(null)
const searching = computed(() => !props.phone || route.name === 'search')
const library = useLibraryStore()
const title = computed(() => {
  if (route.name === 'dataset') return library.all.find((d) => d.id === route.params.id)?.name
  if (route.name === 'page') return library.allPages.find((p) => p.id === route.params.id)?.name
  const key = screens[String(route.name)]?.title
  return key ? t(key) : undefined
})

async function focusSearch(): Promise<void> {
  if (!searching.value) await router.push({ name: 'search' })
  await nextTick()
  search.value?.focus()
}

defineExpose({ focusSearch })
</script>

<template>
  <header
    class="sticky top-0 z-20 flex h-[calc(64px+env(safe-area-inset-top))] items-center gap-1 border-b border-line bg-bg ps-2 pe-3 pt-[env(safe-area-inset-top)] sm:ps-3"
  >
    <button
      type="button"
      :class="iconButton"
      :aria-label="$t('topbar.menu')"
      :aria-expanded="drawerOpen"
      :title="$t('topbar.menu')"
      @click="emit('menu')"
    >
      <Menu :size="20" />
    </button>
    <RouterLink
      v-if="!phone"
      :to="session.homeRoute"
      class="ms-1 flex w-[200px] shrink-0 items-center gap-2.5 pe-4"
      data-testid="topbar-logo"
    >
      <AppLogo />
      <span class="text-[calc(var(--type)*1.0625)] font-semibold tracking-[-0.02em]">{{
        branding.name
      }}</span>
    </RouterLink>
    <!-- The end margin is the room for the count of unsent changes, up to "99+"; it follows the text
       size, as the count does. A touch-sized sync button already lends the count some of its width. -->
    <SearchField
      v-if="searching"
      ref="search"
      class="ms-1 me-[calc(var(--type)+4px)] sm:ms-4 pointer-coarse:me-[var(--type)]"
    />
    <template v-else>
      <span
        class="min-w-0 flex-1 truncate ps-1.5 text-[calc(var(--type)*1.125)] font-semibold tracking-[-0.02em]"
        data-testid="screen-title"
        >{{ title ?? '' }}</span
      >
      <button
        type="button"
        :class="iconButton"
        :aria-label="$t('search.placeholder')"
        :title="$t('search.placeholder')"
        data-testid="search-button"
        @click="focusSearch"
      >
        <Search :size="20" />
      </button>
    </template>
    <div class="hidden flex-1 lg:block" />
    <SyncStatus :keep-width="searching" />
    <SettingsMenu v-if="!phone" />
    <div class="ms-1.5"><AccountMenu :compact="phone" /></div>
  </header>
</template>
