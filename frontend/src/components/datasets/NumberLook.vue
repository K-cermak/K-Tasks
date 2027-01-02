<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { SCALE, type NumberConfig } from '@/display'
import { numberText, parseNumber } from '@/db/values'
import { PALETTE, colorVar } from '@/palette'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import NumberGauge from '@/components/items/NumberGauge.vue'

/** How a number property shows its values: as a number, a bar or a ring, and in which colour. */
const props = defineProps<{ config: NumberConfig }>()
const emit = defineEmits<{ change: [patch: NumberConfig] }>()

const display = computed(() => props.config.display ?? 'number')
const color = computed(() => props.config.color ?? 'graphite')
const scaled = computed(() => color.value === 'green_red' || color.value === 'red_green')

const stripes = (colors: readonly string[]) =>
  `linear-gradient(to right, ${colors
    .map((c, i) => `${colorVar(c)} ${i * 20}% ${(i + 1) * 20}%`)
    .join(', ')})`
const scales = [
  { value: 'green_red', label: 'greenRed', background: stripes(SCALE) },
  { value: 'red_green', label: 'redGreen', background: stripes([...SCALE].reverse()) },
]

// Typed into a draft: the property saved meanwhile must not put the old maximum back.
const max = ref(numberText(props.config.max ?? 100))
let typing = false
watch(
  () => props.config.max ?? 100,
  (value) => {
    if (!typing) max.value = numberText(value)
  },
)
function setMax(): void {
  typing = false
  const value = parseNumber(max.value) ?? 0
  if (value > 0 && value <= 1e15) emit('change', { max: value })
  else max.value = numberText(props.config.max ?? 100)
}
</script>

<template>
  <div class="ui-field">
    <span class="ui-label">{{ $t('properties.number.display') }}</span>
    <div
      class="grid grid-cols-3 gap-1.5"
      role="radiogroup"
      :aria-label="$t('properties.number.display')"
    >
      <button
        v-for="kind in ['number', 'bar', 'ring'] as const"
        :key="kind"
        type="button"
        role="radio"
        :aria-checked="display === kind"
        class="flex cursor-pointer flex-col items-center gap-1 border border-line p-2 text-label aria-checked:border-ink aria-checked:bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))] aria-checked:font-medium"
        :data-testid="`display-${kind}`"
        @click="emit('change', { display: kind })"
      >
        <span class="flex h-6 items-center" aria-hidden="true">
          <span v-if="kind === 'number'" class="font-medium tabular-nums">42</span>
          <NumberGauge
            v-else
            :value="42"
            :config="{ display: kind }"
            :class="kind === 'bar' && 'w-12'"
          />
        </span>
        {{ $t(`properties.number.${kind}`) }}
      </button>
    </div>
  </div>

  <div class="ui-field">
    <span class="ui-label">{{ $t('datasets.color') }}</span>
    <div class="flex flex-wrap gap-1.5" role="radiogroup" :aria-label="$t('datasets.color')">
      <button
        v-for="hue in PALETTE"
        :key="hue"
        type="button"
        role="radio"
        :aria-checked="color === hue"
        :aria-label="$t(`colors.${hue}`)"
        :title="$t(`colors.${hue}`)"
        class="size-[22px] cursor-pointer outline-offset-2 aria-checked:outline-2 aria-checked:outline-ink pointer-coarse:size-8"
        :style="{ background: colorVar(hue) }"
        @click="emit('change', { color: hue })"
      />
      <button
        v-for="scale in scales"
        :key="scale.value"
        type="button"
        role="radio"
        :aria-checked="color === scale.value"
        :aria-label="$t(`properties.number.${scale.label}`)"
        :title="$t(`properties.number.${scale.label}`)"
        class="h-[22px] w-[50px] cursor-pointer outline-offset-2 aria-checked:outline-2 aria-checked:outline-ink pointer-coarse:h-8 pointer-coarse:w-[70px]"
        :style="{ background: scale.background }"
        :data-testid="`color-${scale.value}`"
        @click="emit('change', { color: scale.value })"
      />
    </div>
  </div>

  <label v-if="display !== 'number' || scaled" class="ui-field">
    <span class="ui-label">{{ $t('properties.number.max') }}</span>
    <input
      v-model="max"
      type="text"
      inputmode="decimal"
      class="ui-input"
      data-testid="number-max"
      @input="typing = true"
      @change="setMax"
    />
  </label>
  <label v-if="display !== 'number'" class="flex min-h-9 cursor-pointer items-center gap-3">
    <UiCheckbox
      :model-value="config.show_number !== false"
      data-testid="show-number"
      @update:model-value="(value) => emit('change', { show_number: value === true })"
    />
    <span>{{ $t('properties.number.showNumber') }}</span>
  </label>
</template>
