<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CloudSun } from '@lucide/vue'
import { useWeather, type Place } from '@/composables/useWeather'
import type { LocalBlock } from '@/db/schema'
import { formatMoment } from '@/display'
import { temperature, weatherColor, weatherIcon, weatherKind } from '@/widgets/weather'
import UiSpinner from '@/components/ui/UiSpinner.vue'
import BlockTitle from './BlockTitle.vue'

/**
 * The weather at a place (SPEC 7.11), from Open-Meteo through the server. Turned off by an admin,
 * the block shows only its place.
 */
const props = defineProps<{
  block: LocalBlock
  height: number
  stretch: boolean
  header: boolean
}>()

const { t, locale } = useI18n()
const place = computed(() => (props.block.place ?? null) as Place | null)
const { weather, failed, loading, enabled } = useWeather(place)
const unit = computed(() => (props.block.unit === 'f' ? 'f' : 'c'))
const deg = (celsius: number) => temperature(celsius, unit.value, locale.value)
const tint = (kind: ReturnType<typeof weatherKind>, day = true) =>
  props.block.colored ? { color: `var(--hue-${weatherColor(kind, day)})` } : undefined

const now = computed(() => {
  const w = weather.value
  if (!w) return null
  const kind = weatherKind(w.current.code)
  const day = w.current.is_day
  return { kind, day, icon: weatherIcon(kind, day), today: w.days[0] }
})
const days = computed(() =>
  (weather.value?.days ?? []).slice(1, 6).map((day) => {
    const [y, m, d] = day.date.split('-').map(Number) as [number, number, number]
    const kind = weatherKind(day.code)
    return {
      ...day,
      kind,
      icon: weatherIcon(kind),
      weekday: new Intl.DateTimeFormat(locale.value, { weekday: 'short', timeZone: 'UTC' }).format(
        new Date(Date.UTC(y, m - 1, d)),
      ),
    }
  }),
)
const highLow = (high: number, low: number) =>
  t('pages.weather.highLow', { high: deg(high), low: deg(low) })
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div
      v-if="header || !enabled"
      class="flex h-11 shrink-0 items-center gap-2 pe-1"
      :class="enabled && 'border-b border-line'"
    >
      <slot name="grip" />
      <BlockTitle :block="block" :always="!enabled">
        <component
          :is="now?.icon ?? CloudSun"
          :size="16"
          class="shrink-0 text-muted"
          :style="now && tint(now.kind, now.day)"
        />
        <span class="min-w-0 truncate font-medium" data-testid="weather-place">{{
          place?.name
        }}</span>
      </BlockTitle>
      <div class="ms-auto">
        <slot name="menu" />
      </div>
    </div>
    <div
      v-if="enabled"
      class="flex min-h-0 flex-col overflow-auto overscroll-x-contain"
      :class="stretch ? 'flex-1' : 'shrink-0'"
      :style="stretch ? { minHeight: `${height}px` } : { height: `${height}px` }"
    >
      <template v-if="now && weather">
        <div class="flex flex-1 items-center justify-center gap-4 p-4" data-testid="weather-now">
          <component
            :is="now.icon"
            :size="44"
            :stroke-width="1.5"
            class="shrink-0"
            :style="tint(now.kind, now.day)"
            data-testid="weather-icon"
          />
          <span
            class="text-[calc(var(--type)*2.75)] leading-none font-semibold tracking-[-0.02em] tabular-nums"
            data-testid="weather-temperature"
            >{{ deg(weather.current.temperature) }}</span
          >
          <div class="flex min-w-0 flex-col">
            <span class="truncate font-medium" data-testid="weather-description">{{
              $t(`pages.weather.kinds.${now.kind}`)
            }}</span>
            <span class="ui-meta truncate">
              {{ $t('pages.weather.feelsLike', { temperature: deg(weather.current.apparent) }) }}
            </span>
            <span
              v-if="now.today"
              class="ui-meta truncate tabular-nums"
              :aria-label="highLow(now.today.high, now.today.low)"
              >{{ deg(now.today.high) }} / {{ deg(now.today.low) }}</span
            >
          </div>
        </div>
        <ol
          v-if="block.forecast && days.length"
          class="grid grid-cols-5 border-t border-line"
          data-testid="weather-days"
        >
          <li
            v-for="day in days"
            :key="day.date"
            class="flex min-w-0 flex-col items-center gap-1 px-1 py-3 text-center"
          >
            <span class="ui-meta truncate">{{ day.weekday }}</span>
            <component
              :is="day.icon"
              :size="22"
              :stroke-width="1.5"
              role="img"
              :aria-label="$t(`pages.weather.kinds.${day.kind}`)"
              :style="tint(day.kind)"
            />
            <span class="tabular-nums" :aria-label="highLow(day.high, day.low)">
              {{ deg(day.high) }} <span class="text-muted">{{ deg(day.low) }}</span>
            </span>
          </li>
        </ol>
        <p class="ui-meta truncate px-4 pt-1 pb-2 text-center" data-testid="weather-updated">
          {{ $t('pages.weather.updated', { time: formatMoment(weather.fetched_at) }) }} ·
          <a
            href="https://open-meteo.com/"
            target="_blank"
            rel="noopener noreferrer"
            class="hover:text-ink hover:underline"
            >Open-Meteo</a
          >
        </p>
      </template>
      <div v-else-if="loading" class="grid flex-1 place-items-center">
        <UiSpinner />
      </div>
      <p
        v-else-if="failed"
        class="grid flex-1 place-items-center p-4 text-center text-muted"
        data-testid="weather-failed"
      >
        {{ $t('pages.weather.unavailable') }}
      </p>
    </div>
  </div>
</template>
