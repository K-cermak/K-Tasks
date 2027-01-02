<script setup lang="ts">
import { ref } from 'vue'
import { Menu } from '@lucide/vue'
import AppLogo from '@/components/AppLogo.vue'
import branding from '@branding'
import { useSessionStore } from '@/stores/session'
import { iconButton } from '@/components/ui/menu'
import SyncStatus from '@/components/SyncStatus.vue'
import AccountMenu from './AccountMenu.vue'
import SearchField from './SearchField.vue'
import SettingsMenu from './SettingsMenu.vue'

defineProps<{ phone: boolean; drawerOpen: boolean }>()
const emit = defineEmits<{ menu: [] }>()
const session = useSessionStore()
const search = ref<{ focus: () => void } | null>(null)

defineExpose({ focusSearch: () => search.value?.focus() })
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
      ref="search"
      class="ms-1 me-[calc(var(--type)+4px)] sm:ms-4 pointer-coarse:me-[var(--type)]"
    />
    <div class="hidden flex-1 lg:block" />
    <SyncStatus />
    <SettingsMenu v-if="!phone" />
    <div class="ms-1.5"><AccountMenu :compact="phone" /></div>
  </header>
</template>
