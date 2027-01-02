<script setup lang="ts">
import { computed } from 'vue'
import { EyeOff } from '@lucide/vue'
import { update } from '@/db/repo'
import type { LocalBlock } from '@/db/schema'

/**
 * The icon and name in the header of a block. A header that hides while viewing still shows while
 * editing, for the grip and the menu, so here it is muted and says so (SPEC 7.2).
 */
const props = defineProps<{
  block: LocalBlock
  /** The header is all the block has to show, so it never hides. */
  always?: boolean
}>()
const hidden = computed(() => props.block.show_header === false && !props.always)
</script>

<template>
  <!-- In a narrow column the name gives way to the eye, as the tools beside it need their room. -->
  <div
    class="flex min-w-18 items-center gap-2"
    :class="hidden && 'text-muted [&>a]:min-w-3 [&>svg]:opacity-50 [&>svg]:grayscale'"
  >
    <slot />
    <button
      v-if="hidden"
      type="button"
      class="ui-hit grid size-7 shrink-0 cursor-pointer place-items-center text-muted hover:bg-[var(--hover-tint)] hover:text-ink"
      :aria-label="$t('pages.showHeader')"
      :title="$t('pages.headerHidden')"
      data-testid="header-hidden"
      @click="update('block', block.id, { show_header: true })"
    >
      <EyeOff :size="16" />
    </button>
  </div>
</template>
