<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Calendar, Clock, MapPin, Tag } from '@lucide/vue'
import { useCalendars } from '@/composables/useCalendars'
import { useNow } from '@/composables/useNow'
import type { LocalBlock } from '@/db/schema'
import { formatClock, formatDate, formatMoment } from '@/display'
import { colorVar } from '@/palette'
import { addDays } from '@/query/dates'
import { useSessionStore } from '@/stores/session'
import {
  agenda,
  calendarTitle,
  linkParts,
  plainText,
  sourceName,
  withTags,
  type CalendarEvent,
  type CalendarSource,
  type DayEvent,
} from '@/widgets/calendar'
import { wallClock } from '@/widgets/clock'
import UiSheet from '@/components/ui/UiSheet.vue'
import UiSpinner from '@/components/ui/UiSpinner.vue'
import BlockTitle from './BlockTitle.vue'

/**
 * The next days of calendars given by their addresses (SPEC 7.13), fetched by the server and only
 * read. Turned off by an admin, the block shows only its header.
 */
const props = defineProps<{
  block: LocalBlock
  height: number
  stretch: boolean
  header: boolean
}>()

const { t } = useI18n()
const session = useSessionStore()
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const zone = computed(() => session.user?.timezone || deviceZone)
const sources = computed(() => (props.block.calendars ?? []) as CalendarSource[])
const { answers, errors, loading, enabled, fetchedAt } = useCalendars(props.block.id, sources, zone)

const now = useNow(() => false)
const wall = computed(() => new Date(wallClock(now.value, zone.value)).toISOString().slice(0, 16))
const today = computed(() => wall.value.slice(0, 10))
const days = computed(() =>
  agenda(
    sources.value.map((source) => ({
      source,
      events: withTags(answers.value[source.url]?.events ?? [], props.block.only_tags ?? []),
    })),
    wall.value,
    props.block.days ?? 7,
  ),
)

const MAX_TAGS = 3
const tagsOf = (event: CalendarEvent) => (props.block.show_tags === false ? [] : (event.tags ?? []))

/** Why a calendar is missing; without a connection, only when there is nothing older to show. */
const problems = computed(() =>
  sources.value.flatMap((source) => {
    const code = errors.value[source.url]
    if (!code) return []
    let message: string
    if (code === 'calendar_private') message = t('pages.calendar.internal')
    else if (code === 'calendar_invalid') message = t('pages.calendar.invalid')
    else if (answers.value[source.url]) return []
    else message = t('pages.calendar.unavailable')
    return [{ name: sourceName(source), message }]
  }),
)

function times({ event, start, end }: DayEvent): string {
  if (!start && !end) return t('pages.calendar.allDay')
  const from = start ? formatClock(start) : ''
  if (!end || event.start === event.end) return from
  return `${from} – ${formatClock(end)}`.trim()
}

const shown = ref<DayEvent | null>(null)
const detail = ref(false)
function show(event: DayEvent): void {
  shown.value = event
  detail.value = true
}
function when(event: CalendarEvent): string {
  const first = event.start.slice(0, 10)
  if (event.all_day) {
    const last = addDays(event.end.slice(0, 10), -1)
    const start = formatDate(first, today.value)
    return last > first ? `${start} – ${formatDate(last, today.value)}` : start
  }
  const start = formatDate(event.start, today.value)
  if (event.end === event.start) return start
  const sameDay = event.end.slice(0, 10) === first
  return `${start} – ${sameDay ? formatClock(event.end.slice(11)) : formatDate(event.end, today.value)}`
}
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
        <Calendar :size="16" class="shrink-0 text-muted" />
        <span class="min-w-0 truncate font-medium" data-testid="calendar-title">{{
          calendarTitle(sources, $t('pages.kinds.calendar'))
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
      <section v-for="day in days" :key="day.date" data-testid="calendar-day">
        <h3 class="ui-meta px-3 pt-3 pb-1 font-medium">{{ formatDate(day.date, today) }}</h3>
        <ul>
          <li v-for="(item, i) in day.events" :key="i">
            <button
              type="button"
              class="flex w-full cursor-pointer gap-2.5 px-3 py-1.5 text-start -outline-offset-2 hover:bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))]"
              data-testid="calendar-event"
              @click="show(item)"
            >
              <span
                class="w-[3px] shrink-0"
                :class="item.over && 'opacity-50'"
                :style="{ background: colorVar(item.source.color) }"
              />
              <span class="flex min-w-0 flex-col" :class="item.over && 'text-muted'">
                <span class="truncate">{{
                  item.event.title || $t('pages.calendar.untitled')
                }}</span>
                <span class="ui-meta truncate tabular-nums">
                  {{ times(item)
                  }}<template v-if="block.show_location !== false && item.event.location">
                    · {{ item.event.location }}</template
                  >
                </span>
                <span
                  v-if="tagsOf(item.event).length"
                  class="flex flex-wrap items-center gap-1 pt-1"
                  data-testid="calendar-tags"
                >
                  <span
                    v-for="name in tagsOf(item.event).slice(0, MAX_TAGS)"
                    :key="name"
                    class="ui-badge max-w-full"
                    ><span class="truncate">{{ name }}</span></span
                  >
                  <span v-if="tagsOf(item.event).length > MAX_TAGS" class="ui-meta"
                    >+{{ tagsOf(item.event).length - MAX_TAGS }}</span
                  >
                </span>
              </span>
            </button>
          </li>
        </ul>
      </section>
      <div v-if="!days.length && loading && !fetchedAt" class="grid flex-1 place-items-center">
        <UiSpinner />
      </div>
      <p
        v-else-if="!days.length && !problems.length"
        class="grid flex-1 place-items-center p-4 text-center text-muted"
        data-testid="calendar-empty"
      >
        {{ $t('pages.calendar.empty') }}
      </p>
      <ul v-if="problems.length" class="flex flex-col gap-1 px-3 py-3 text-label text-muted">
        <li v-for="(problem, i) in problems" :key="i" data-testid="calendar-problem">
          <b class="font-medium text-ink">{{ problem.name }}</b><br />{{ problem.message }}
        </li>
      </ul>
      <p
        v-if="fetchedAt"
        class="ui-meta mt-auto truncate px-3 pt-3 pb-2"
        data-testid="calendar-updated"
      >
        {{ $t('pages.weather.updated', { time: formatMoment(fetchedAt) }) }}
      </p>
    </div>

    <UiSheet v-model:open="detail" :title="shown?.event.title || $t('pages.calendar.untitled')">
      <div v-if="shown" class="flex flex-col gap-3" data-testid="calendar-detail">
        <p class="flex gap-2.5">
          <Clock :size="16" class="mt-1 shrink-0 text-muted" />
          <span class="tabular-nums">{{ when(shown.event) }}</span>
        </p>
        <p v-if="shown.event.location" class="flex gap-2.5">
          <MapPin :size="16" class="mt-1 shrink-0 text-muted" />
          <span class="min-w-0 [overflow-wrap:anywhere]">
            <template v-for="(part, i) in linkParts(shown.event.location)" :key="i"
              ><a
                v-if="part.href"
                :href="part.href"
                class="rich-link"
                target="_blank"
                rel="noopener noreferrer"
                >{{ part.text }}</a
              ><template v-else>{{ part.text }}</template></template
            >
          </span>
        </p>
        <p class="flex gap-2.5">
          <Calendar :size="16" class="mt-1 shrink-0 text-muted" />
          <span class="flex min-w-0 items-center gap-2">
            <i class="size-2.5 shrink-0" :style="{ background: colorVar(shown.source.color) }" />
            <span class="truncate">{{ sourceName(shown.source) }}</span>
          </span>
        </p>
        <div v-if="shown.event.tags?.length" class="flex gap-2.5">
          <Tag :size="16" class="mt-1 shrink-0 text-muted" />
          <ul class="flex min-w-0 flex-wrap items-center gap-1" data-testid="calendar-detail-tags">
            <li v-for="name in shown.event.tags" :key="name" class="ui-badge max-w-full">
              <span class="truncate">{{ name }}</span>
            </li>
          </ul>
        </div>
        <!-- prettier-ignore -->
        <p
          v-if="shown.event.description"
          class="border-t border-line pt-3 [overflow-wrap:anywhere] whitespace-pre-line"
          data-testid="calendar-description"
        ><template v-for="(part, i) in linkParts(plainText(shown.event.description))" :key="i"><a v-if="part.href" :href="part.href" class="rich-link" target="_blank" rel="noopener noreferrer">{{ part.text }}</a><template v-else>{{ part.text }}</template></template></p>
      </div>
    </UiSheet>
  </div>
</template>
