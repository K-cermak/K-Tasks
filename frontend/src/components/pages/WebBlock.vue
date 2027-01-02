<script setup lang="ts">
import { computed, ref } from 'vue'
import { AppWindow, ExternalLink, RotateCw, WifiOff } from '@lucide/vue'
import { useOnline } from '@/composables/useOnline'
import type { LocalBlock } from '@/db/schema'
import BlockTitle from './BlockTitle.vue'

/**
 * An embedded web page (SPEC 7.7). The frame may never navigate the app, and many sites refuse to
 * be embedded without the page being told, so "Open in a new window" is always in the header.
 * Without the header, its buttons lie over the corner of the page. Offline, the block shows only its
 * title and the link.
 */
const props = defineProps<{
  block: LocalBlock
  height: number
  stretch: boolean
  header: boolean
}>()

const online = useOnline()
const reloads = ref(0)
const host = computed(() => {
  try {
    return new URL(props.block.url).host
  } catch {
    return props.block.url
  }
})
const title = computed(() => props.block.title || host.value)
const headerButton =
  'grid size-8 shrink-0 cursor-pointer place-items-center text-muted hover:bg-[var(--hover-tint)] hover:text-ink'
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div
      v-if="header || online"
      :class="
        header
          ? 'flex h-11 shrink-0 items-center gap-2 border-b border-line pe-1'
          : 'absolute end-1 top-1 z-[1] border border-line bg-bg opacity-0 transition-opacity duration-150 group-hover/block:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100'
      "
      :data-testid="header ? undefined : 'web-corner'"
    >
      <template v-if="header">
        <slot name="grip" />
        <BlockTitle :block="block">
          <AppWindow :size="16" class="shrink-0 text-muted" />
          <span class="min-w-0 truncate font-medium" data-testid="web-title">{{ title }}</span>
          <span class="ui-meta hidden min-w-0 truncate sm:inline">{{ host }}</span>
        </BlockTitle>
      </template>
      <div class="ms-auto flex shrink-0 items-center">
        <a
          :href="block.url"
          target="_blank"
          rel="noopener noreferrer"
          :class="headerButton"
          :aria-label="$t('pages.openWindow')"
          :title="$t('pages.openWindow')"
          data-testid="web-open"
        >
          <ExternalLink :size="16" />
        </a>
        <button
          v-if="online"
          type="button"
          :class="headerButton"
          :aria-label="$t('pages.reload')"
          :title="$t('pages.reload')"
          data-testid="web-reload"
          @click="reloads++"
        >
          <RotateCw :size="16" />
        </button>
        <slot name="menu" />
      </div>
    </div>
    <iframe
      v-if="online"
      :key="reloads"
      :src="block.url"
      :title="title"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      referrerpolicy="no-referrer"
      loading="lazy"
      class="block w-full border-0 bg-bg"
      :class="stretch ? 'flex-1' : 'shrink-0'"
      :style="stretch ? { minHeight: `${height}px` } : { height: `${height}px` }"
      data-testid="web-frame"
    />
    <div
      v-else
      class="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
      :style="{ minHeight: `${Math.min(height, 200)}px` }"
      data-testid="web-offline"
    >
      <WifiOff :size="24" class="text-faint" />
      <p class="text-muted">{{ $t('pages.webOffline') }}</p>
      <a
        :href="block.url"
        target="_blank"
        rel="noopener noreferrer"
        class="ui-meta max-w-full truncate text-accent underline"
      >
        {{ block.url }}
      </a>
    </div>
  </div>
</template>
