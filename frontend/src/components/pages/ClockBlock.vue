<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Clock } from '@lucide/vue'
import type { LocalBlock } from '@/db/schema'
import { useSessionStore } from '@/stores/session'
import { handAngles, timeIn, utcOffset, zoneCity, zoneDifference } from '@/widgets/clock'

/** The current time in a zone (SPEC 7.10), from the device's clock, so it also runs offline. */
const props = defineProps<{
  block: LocalBlock
  height: number
  stretch: boolean
  header: boolean
}>()

const { locale } = useI18n()
const session = useSessionStore()
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const own = computed(() => session.user?.timezone || deviceZone)
const zone = computed(() => props.block.zone || own.value)
const seconds = computed(() => !!props.block.seconds)
const analog = computed(() => props.block.face === 'analog')

const now = ref(new Date())
let timer: ReturnType<typeof setTimeout> | undefined
// Wakes at the next whole second, or minute when nothing shows seconds, so the time never lags.
function tick(): void {
  now.value = new Date()
  const ms = now.value.getTime()
  const step = seconds.value ? 1000 : 60_000
  timer = setTimeout(tick, step - (ms % step) + 5)
}
function restart(): void {
  clearTimeout(timer)
  tick()
}
// Turning the seconds on must not wait for the minute the clock is asleep for.
watch(seconds, restart)
onMounted(() => {
  tick()
  document.addEventListener('visibilitychange', restart)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', restart)
})

const hourCycle = computed(() => (session.user?.time_format === '12h' ? 'h12' : 'h23'))
const time = computed(() =>
  new Intl.DateTimeFormat(locale.value, {
    timeZone: zone.value,
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds.value ? { second: '2-digit' } : {}),
    hourCycle: hourCycle.value,
  }).format(now.value),
)
const date = computed(() =>
  new Intl.DateTimeFormat(locale.value, {
    timeZone: zone.value,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now.value),
)
// "Prague · UTC+1", and for another zone than the profile's also how far ahead it is.
const zoneText = computed(() => {
  if (props.block.show_zone === false) return null
  const parts = [zoneCity(zone.value), utcOffset(now.value, zone.value, locale.value)]
  if (zone.value !== own.value) {
    const difference = zoneDifference(now.value, zone.value, own.value, locale.value)
    if (difference) parts.push(difference)
  }
  return parts.join(' · ')
})
const hands = computed(() => handAngles(timeIn(now.value, zone.value)))
const marks = Array.from({ length: 12 }, (_, i) => i * 30)
// The dial takes the block's height but the lines under it and the padding.
const dial = computed(() => Math.max(80, props.height - (zoneText.value ? 84 : 64)))
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div v-if="header" class="flex h-11 shrink-0 items-center gap-2 border-b border-line pe-1">
      <slot name="grip" />
      <Clock :size="16" class="shrink-0 text-muted" />
      <div class="ms-auto">
        <slot name="menu" />
      </div>
    </div>
    <div
      class="flex min-h-0 flex-col items-center justify-center gap-2 overflow-hidden p-4"
      :class="stretch ? 'flex-1' : 'shrink-0'"
      :style="stretch ? { minHeight: `${height}px` } : { height: `${height}px` }"
    >
      <svg
        v-if="analog"
        viewBox="0 0 100 100"
        class="aspect-square max-w-full shrink-0"
        :style="{ height: `${dial}px` }"
        aria-hidden="true"
        data-testid="clock-analog"
      >
        <circle cx="50" cy="50" r="47" fill="none" stroke="var(--line)" stroke-width="1.5" />
        <line
          v-for="angle in marks"
          :key="angle"
          x1="50"
          :y1="angle % 90 === 0 ? 7 : 8"
          x2="50"
          :y2="angle % 90 === 0 ? 15 : 12"
          stroke="var(--muted)"
          :stroke-width="angle % 90 === 0 ? 2.5 : 1.5"
          :transform="`rotate(${angle} 50 50)`"
        />
        <line
          x1="50"
          y1="54"
          x2="50"
          y2="27"
          stroke="var(--ink)"
          stroke-width="4"
          stroke-linecap="round"
          :transform="`rotate(${hands.hour} 50 50)`"
          data-testid="clock-hour"
        />
        <line
          x1="50"
          y1="55"
          x2="50"
          y2="14"
          stroke="var(--ink)"
          stroke-width="2.5"
          stroke-linecap="round"
          :transform="`rotate(${hands.minute} 50 50)`"
        />
        <line
          v-if="seconds"
          x1="50"
          y1="58"
          x2="50"
          y2="11"
          stroke="var(--accent)"
          stroke-width="1"
          :transform="`rotate(${hands.second} 50 50)`"
          data-testid="clock-second"
        />
        <circle cx="50" cy="50" r="2.5" :fill="seconds ? 'var(--accent)' : 'var(--ink)'" />
      </svg>
      <span
        :class="
          analog
            ? 'sr-only'
            : 'text-[calc(var(--type)*2.75)] leading-none font-semibold tracking-[-0.02em] tabular-nums'
        "
        data-testid="clock-time"
        >{{ time }}</span
      >
      <span class="ui-meta text-center" data-testid="clock-date">{{ date }}</span>
      <span v-if="zoneText" class="ui-meta text-center" data-testid="clock-zone">{{
        zoneText
      }}</span>
    </div>
  </div>
</template>
