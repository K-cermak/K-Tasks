<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useNow } from '@/composables/useNow'
import type { LocalBlock } from '@/db/schema'
import { formatClock } from '@/display'
import { useSessionStore } from '@/stores/session'
import { countTo, daysFigure, occurrence, unitFigures, type Precision } from '@/widgets/countdown'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'
import BlockTitle from './BlockTitle.vue'

/** The time left until a date, or since it (SPEC 7.12), from the device's clock. */
const props = defineProps<{
  block: LocalBlock
  height: number
  stretch: boolean
  header: boolean
}>()

const { t, locale } = useI18n()
const session = useSessionStore()
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const zone = computed(() => session.user?.timezone || deviceZone)
const precision = computed(() => props.block.precision as Precision)
const now = useNow(() => precision.value === 'seconds')

const target = computed(() =>
  props.block.date ? occurrence(props.block.date, props.block.yearly, now.value, zone.value) : null,
)
const count = computed(() =>
  target.value ? countTo(target.value, precision.value, now.value, zone.value) : null,
)
/** The nearest days have a name instead of a number. */
const word = computed(() => {
  if (!count.value || precision.value !== 'days' || count.value.days > 1) return null
  if (count.value.days === 0) return t('dates.today')
  return t(count.value.passed ? 'dates.yesterday' : 'dates.tomorrow')
})
const figures = computed(() => {
  if (!count.value) return []
  return precision.value === 'days'
    ? [daysFigure(count.value, locale.value)]
    : unitFigures(count.value, precision.value, locale.value)
})
const dateText = computed(() => {
  if (!target.value || props.block.show_date === false) return null
  const day = new Intl.DateTimeFormat(locale.value, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${target.value.slice(0, 10)}T00:00Z`))
  const time = target.value.slice(11)
  return time ? `${day} · ${formatClock(time)}` : day
})
const large = 'leading-none font-semibold tracking-[-0.02em] tabular-nums'
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div v-if="header" class="flex h-11 shrink-0 items-center gap-2 border-b border-line pe-1">
      <slot name="grip" />
      <BlockTitle :block="block">
        <DatasetIcon :icon="block.icon" :color="block.color" fallback="hourglass" :size="16" />
        <span class="min-w-0 truncate font-medium" data-testid="countdown-title">{{
          block.title || $t('pages.kinds.countdown')
        }}</span>
      </BlockTitle>
      <div class="ms-auto">
        <slot name="menu" />
      </div>
    </div>
    <div
      class="flex min-h-0 flex-col items-center justify-center gap-2 overflow-hidden px-4 py-3"
      :class="stretch ? 'flex-1' : 'shrink-0'"
      :style="stretch ? { minHeight: `${height}px` } : { height: `${height}px` }"
    >
      <span
        v-if="!header && block.title"
        class="max-w-full truncate font-medium"
        data-testid="countdown-title"
        >{{ block.title }}</span
      >
      <span v-if="count?.passed && precision !== 'days'" class="ui-meta">{{
        $t('pages.countdown.passed')
      }}</span>
      <div
        class="flex flex-wrap items-end justify-center gap-x-4 gap-y-1"
        data-testid="countdown-count"
      >
        <span v-if="word" :class="[large, 'text-[calc(var(--type)*2)]']">{{ word }}</span>
        <template v-else>
          <span
            v-for="(part, index) in figures"
            :key="index"
            class="flex flex-col items-center gap-1 text-center"
          >
            <span v-if="part.number === null" :class="[large, 'text-[calc(var(--type)*2)]']">{{
              part.before
            }}</span>
            <template v-else>
              <span v-if="part.before" class="ui-meta">{{ part.before }}</span>
              <span
                :class="[
                  large,
                  figures.length > 1
                    ? 'text-[calc(var(--type)*2)]'
                    : 'text-[calc(var(--type)*2.75)]',
                ]"
                >{{ part.number }}</span
              >
              <span class="ui-meta">{{ part.after }}</span>
            </template>
          </span>
        </template>
      </div>
      <span v-if="dateText" class="ui-meta text-center" data-testid="countdown-date">{{
        dateText
      }}</span>
    </div>
  </div>
</template>
