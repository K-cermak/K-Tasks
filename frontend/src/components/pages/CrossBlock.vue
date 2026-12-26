<script setup lang="ts">
import { computed } from 'vue'
import type { CrossKind } from '@/composables/useCross'
import { useMediaQuery } from '@/composables/useMediaQuery'
import type { LocalBlock } from '@/db/schema'
import { screens } from '@/screens'
import CrossList from '@/components/cross/CrossList.vue'

/** Today, Upcoming or Starred in a block on a page (SPEC 7.9), with the screen's own list. */
const props = defineProps<{ block: LocalBlock; height: number; stretch: boolean }>()
const phone = useMediaQuery('(max-width: 639px)')
const kind = computed(() => (props.block.screen ?? 'today') as CrossKind)
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex h-11 shrink-0 items-center gap-2 border-b border-line pe-1">
      <slot name="grip" />
      <component :is="screens[kind]!.icon" :size="16" class="shrink-0" />
      <RouterLink
        :to="{ name: kind }"
        class="min-w-12 truncate font-medium hover:underline"
        data-testid="block-screen-name"
      >
        {{ $t(screens[kind]!.title) }}
      </RouterLink>
      <div class="ms-auto">
        <slot name="menu" />
      </div>
    </div>
    <div
      class="min-h-0 overflow-auto overscroll-contain"
      :class="stretch && !phone ? 'flex-1' : 'shrink-0'"
      :style="
        phone
          ? { maxHeight: `${height}px` }
          : stretch
            ? { minHeight: `${height}px` }
            : { height: `${height}px` }
      "
    >
      <CrossList :kind="kind" in-block />
    </div>
  </div>
</template>
