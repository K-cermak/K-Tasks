<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Calendar, Check, Link } from '@lucide/vue'
import {
  dueState,
  formatDateValue,
  formatMoment,
  formatNumber,
  numberColor,
  type NumberConfig,
} from '@/display'
import { textColor } from '@/palette'
import type { LocalItem, LocalOption, LocalProperty } from '@/db/schema'
import type { DateValue } from '@/db/values'
import NumberGauge from './NumberGauge.vue'
import OptionChip from './OptionChip.vue'
import RatingStars from './RatingStars.vue'

/**
 * A property value as it reads in a list row, on a card or in the detail. Empty values render
 * nothing. `due` marks the dataset's due date of an item not done, which shows past and today.
 */
const props = defineProps<{
  property: LocalProperty
  item: LocalItem
  options: Map<string, LocalOption>
  due?: boolean
  /** The label of a checked checkbox, which on its own would say nothing. */
  named?: boolean
  /** In a table cell, where a bar takes the width the number leaves. */
  cell?: boolean
  today: string
}>()

const { t } = useI18n()
const value = computed(() => props.item.values[props.property.id])
const time = computed(() => {
  const field = { created: 'created_at', edited: 'updated_at', completed: 'completed_at' } as const
  const key = field[props.property.type as keyof typeof field]
  return key ? props.item[key] : null
})
const chosen = computed(() => {
  const v = value.value
  const ids = Array.isArray(v) ? (v as string[]) : typeof v === 'string' ? [v] : []
  return ids.flatMap((id) => props.options.get(id) ?? [])
})
const state = computed(() => (props.due && value.value ? dueState(value.value as DateValue) : null))
const number = computed(() => props.property.config as NumberConfig)
const gauge = computed(() => number.value.display === 'bar' || number.value.display === 'ring')
/** The number's own colour; beside a bar or a ring, which has it, the number stays plain. */
const numberStyle = computed(() => {
  const color = numberColor(value.value as number, number.value)
  return gauge.value || color === 'graphite' ? undefined : { color: textColor(color) }
})
</script>

<template>
  <template v-if="time">
    <span class="text-meta text-muted tabular-nums">{{ formatMoment(time) }}</span>
  </template>
  <template v-else-if="value === undefined || value === null || value === ''" />
  <span
    v-else-if="property.type === 'checkbox'"
    class="inline-flex items-center gap-1 text-meta text-muted"
  >
    <template v-if="value === true"
      ><Check :size="13" />{{ named ? property.name : t('values.checked') }}</template
    >
  </span>
  <span
    v-else-if="property.type === 'date'"
    class="inline-flex items-center gap-[5px] text-meta whitespace-nowrap tabular-nums"
    :class="
      state === 'past' ? 'text-danger' : state === 'today' ? 'font-medium text-ink' : 'text-muted'
    "
  >
    <Calendar :size="13" />{{ formatDateValue(value as DateValue, today) }}
  </span>
  <span v-else-if="chosen.length" class="inline-flex max-w-full flex-wrap gap-1">
    <OptionChip
      v-for="option in chosen"
      :key="option.id"
      :name="option.name"
      :color="option.color"
    />
  </span>
  <RatingStars v-else-if="property.type === 'rating'" :value="value as number" />
  <span
    v-else-if="property.type === 'number'"
    class="inline-flex items-center gap-2 tabular-nums"
    :class="cell && number.display === 'bar' && 'min-w-0 flex-1'"
    :style="numberStyle"
  >
    <NumberGauge
      v-if="gauge"
      :value="value as number"
      :config="number"
      :label="number.show_number === false ? property.name : undefined"
      :class="number.display === 'bar' && (cell ? 'min-w-4 flex-1' : 'w-16')"
    />
    <template v-if="!gauge || number.show_number !== false">{{
      formatNumber(value as number, number)
    }}</template>
  </span>
  <span
    v-else-if="property.type === 'url'"
    class="inline-flex min-w-0 items-center gap-1 text-muted"
  >
    <Link :size="13" class="shrink-0" /><span class="truncate">{{ value }}</span>
  </span>
  <span v-else class="min-w-0 truncate">{{ value }}</span>
</template>
