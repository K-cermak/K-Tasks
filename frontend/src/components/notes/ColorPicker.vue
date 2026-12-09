<script setup lang="ts">
import { ref } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Check, Palette } from '@lucide/vue'
import { NOTE_COLORS, noteBackground, type NoteColor } from '@/notes'
import { useSheet } from '@/composables/useSheet'
import { floatingPanel, iconButton } from '@/components/ui/menu'
import SheetBackdrop from '@/components/ui/SheetBackdrop.vue'
import SheetHandle from '@/components/ui/SheetHandle.vue'

withDefaults(
  defineProps<{
    /** Null for several notes of different colours. */
    modelValue: NoteColor | null
    side?: 'top' | 'bottom'
  }>(),
  { side: 'top' },
)
const emit = defineEmits<{ 'update:modelValue': [value: NoteColor] }>()
const open = ref(false)
const sheet = useSheet(open)
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger :class="iconButton" :aria-label="$t('note.color')" :title="$t('note.color')">
      <Palette :size="18" />
    </PopoverTrigger>
    <PopoverPortal>
      <SheetBackdrop v-if="sheet" :open="open" @close="open = false" />
      <PopoverContent
        :class="sheet ? 'ui-sheet' : floatingPanel"
        :side="side"
        align="start"
        :side-offset="4"
        data-testid="color-picker"
      >
        <SheetHandle v-if="sheet" @close="open = false" />
        <p v-if="sheet" class="ui-menu-label">{{ $t('note.color') }}</p>
        <div
          class="grid grid-cols-6 gap-1.5 p-2"
          :class="sheet && 'justify-items-center gap-y-3 px-3 pb-4'"
          role="radiogroup"
          :aria-label="$t('note.color')"
        >
          <button
            v-for="key in NOTE_COLORS"
            :key="key"
            type="button"
            role="radio"
            :aria-checked="modelValue === key"
            :aria-label="$t(`colors.${key}`)"
            :title="$t(`colors.${key}`)"
            class="grid size-8 cursor-pointer place-items-center border border-line-hover text-ink transition-colors duration-150 hover:border-ink aria-checked:border-ink pointer-coarse:size-11"
            :style="{ background: noteBackground(key) }"
            @click="emit('update:modelValue', key)"
          >
            <Check v-if="modelValue === key" :size="16" />
          </button>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
