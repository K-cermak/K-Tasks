<script setup lang="ts">
import { ref } from 'vue'
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from 'reka-ui'
import { useSheet } from '@/composables/useSheet'
import { menuPanel } from './menu'
import SheetBackdrop from './SheetBackdrop.vue'
import SheetHandle from './SheetHandle.vue'

/**
 * A menu beside its button, or a bottom sheet on a phone that a tap beside it, a drag down or Back
 * closes (SPEC 12, Visual design). The trigger's content goes in the `trigger` slot, the items
 * (DropdownMenuItem and friends) in the default one.
 */
defineProps<{
  label: string
  triggerClass?: unknown
  panelClass?: string
  testid?: string
  sideOffset?: number
}>()

const open = ref(false)
const sheet = useSheet(open)
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger :class="triggerClass" :aria-label="label" :data-testid="testid">
      <slot name="trigger" />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <!-- Level with the phone drawer (z 50), so a menu opened from it dims the drawer too; the
           sheet comes later in the page and stays on top. -->
      <SheetBackdrop v-if="sheet" class="z-50" :open="open" @close="open = false" />
      <DropdownMenuContent
        :class="sheet ? 'ui-sheet ui-menu' : [menuPanel, panelClass]"
        align="end"
        :side-offset="sideOffset ?? 4"
      >
        <SheetHandle v-if="sheet" @close="open = false" />
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
