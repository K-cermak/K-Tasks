<script setup lang="ts">
import { computed } from 'vue'
import { formatNumber, numberColor, numberShare, type NumberConfig } from '@/display'
import { colorVar } from '@/palette'

/** A number as a bar or a ring filled up to the property's maximum (SPEC 4.3). */
const props = defineProps<{
  value: number
  config: NumberConfig
  /** Names it for screen readers; left out where the number stands beside it. */
  label?: string
}>()

const share = computed(() => numberShare(props.value, props.config))
const text = computed(() => formatNumber(props.value, props.config))
const color = computed(() => colorVar(numberColor(props.value, props.config)))
// The ring's circumference is 100, so the share reads as its dash.
const RADIUS = 100 / (2 * Math.PI)
</script>

<template>
  <span
    :role="label ? 'meter' : undefined"
    :aria-hidden="label ? undefined : true"
    :aria-label="label"
    :aria-valuenow="label ? share * 100 : undefined"
    :aria-valuemin="label ? 0 : undefined"
    :aria-valuemax="label ? 100 : undefined"
    :aria-valuetext="label ? text : undefined"
    :title="text"
    class="inline-flex items-center"
    :data-testid="`number-${config.display}`"
  >
    <span v-if="config.display === 'bar'" class="h-1.5 w-full bg-line">
      <span class="block h-full" :style="{ width: `${share * 100}%`, background: color }" />
    </span>
    <svg v-else viewBox="0 0 40 40" class="size-[18px] -rotate-90" fill="none" stroke-width="7">
      <circle cx="20" cy="20" :r="RADIUS" stroke="var(--line)" />
      <circle
        v-if="share > 0"
        cx="20"
        cy="20"
        :r="RADIUS"
        :stroke="color"
        :stroke-dasharray="`${share * 100} 100`"
      />
    </svg>
  </span>
</template>
