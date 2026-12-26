<script setup lang="ts">
import {
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogDescription,
  DialogTitle,
} from 'reka-ui'
import { X } from '@lucide/vue'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { focusAutofocusField } from './focus'
import SheetHandle from './SheetHandle.vue'

/**
 * A dialog that rises from the bottom on a phone, where it can be dragged down to close, and sits
 * in the middle of a wider screen (SPEC 12). `bare` leaves out the title row, for content that has
 * its own title and close button.
 */
defineProps<{ title: string; hideTitle?: boolean; bare?: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ closeAutoFocus: [event: Event] }>()

const phone = useMediaQuery('(max-width: 639px)')
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <!-- On a phone level with the drawer (z 50), so a sheet opened from it dims the drawer too. -->
      <DialogOverlay :class="phone ? 'ui-sheet-backdrop z-50' : 'ui-overlay'" />
      <DialogContent
        class="ui-sheet app-sheet"
        @open-auto-focus="focusAutofocusField"
        @close-auto-focus="(event: Event) => emit('closeAutoFocus', event)"
      >
        <SheetHandle v-if="phone" @close="open = false" />
        <DialogTitle v-if="bare" class="sr-only">{{ title }}</DialogTitle>
        <div v-else class="flex h-12 shrink-0 items-center justify-between ps-4 pe-1">
          <DialogTitle class="font-semibold tracking-[-0.01em]" :class="hideTitle && 'sr-only'">
            {{ title }}
          </DialogTitle>
          <button
            type="button"
            class="ui-icon-button ms-auto"
            :aria-label="$t('common.close')"
            @click="open = false"
          >
            <X />
          </button>
        </div>
        <DialogDescription class="sr-only">{{ title }}</DialogDescription>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
          <slot />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
