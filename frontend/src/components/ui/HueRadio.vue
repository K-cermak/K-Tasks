<script setup lang="ts">
import { Ban } from '@lucide/vue'
import { PALETTE, colorVar } from '@/palette'

/** The palette with a first choice of no colour; an empty string stands for it. */
defineProps<{ label: string; modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [color: string] }>()
const swatch =
  'grid size-[22px] shrink-0 cursor-pointer place-items-center outline-offset-2 aria-checked:outline-2 aria-checked:outline-ink pointer-coarse:size-8'
</script>

<template>
  <div class="flex gap-1.5" role="radiogroup" :aria-label="label">
    <button
      type="button"
      role="radio"
      :aria-checked="!modelValue"
      :aria-label="$t('format.noColor')"
      :title="$t('format.noColor')"
      class="border border-line text-muted"
      :class="swatch"
      data-testid="hue-none"
      @mousedown.prevent
      @click="emit('update:modelValue', '')"
    >
      <Ban :size="14" />
    </button>
    <button
      v-for="hue in PALETTE"
      :key="hue"
      type="button"
      role="radio"
      :aria-checked="modelValue === hue"
      :aria-label="$t(`colors.${hue}`)"
      :title="$t(`colors.${hue}`)"
      :class="swatch"
      :style="{ background: colorVar(hue) }"
      :data-testid="`hue-${hue}`"
      @mousedown.prevent
      @click="emit('update:modelValue', hue)"
    />
  </div>
</template>
