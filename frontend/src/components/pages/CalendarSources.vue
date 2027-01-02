<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'
import { Plus, X } from '@lucide/vue'
import type { CalendarSource } from '@/widgets/calendar'
import { calendarUrl } from '@/widgets/calendar'
import ColorSwatch from '@/components/datasets/ColorSwatch.vue'

/** The calendars of a calendar block while it is set up: an address, a name and a colour each. */
const sources = defineModel<CalendarSource[]>({ required: true })
const MAX = 5
const COLORS = ['blue', 'green', 'orange', 'violet', 'red']
const list = useTemplateRef('list')

function change(index: number, patch: Partial<CalendarSource>): void {
  sources.value = sources.value.map((s, i) => (i === index ? { ...s, ...patch } : s))
}
async function add(): Promise<void> {
  const color = COLORS.find((c) => !sources.value.some((s) => s.color === c)) ?? COLORS[0]!
  sources.value = [...sources.value, { name: '', url: '', color }]
  await nextTick()
  list.value?.querySelector<HTMLInputElement>('li:last-child input[type=text]')?.focus()
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <ul v-if="sources.length" ref="list" class="flex flex-col gap-3">
      <li
        v-for="(source, i) in sources"
        :key="i"
        class="flex flex-col gap-3 border border-line p-3"
        data-testid="calendar-source"
      >
        <div class="ui-field">
          <label class="ui-label" :for="`calendar-name-${i}`">{{ $t('properties.name') }}</label>
          <div class="flex items-center gap-1">
            <ColorSwatch
              :model-value="source.color"
              :label="
                $t('properties.optionColor', { name: source.name || $t('pages.kinds.calendar') })
              "
              @update:model-value="(color) => change(i, { color })"
            />
            <input
              :id="`calendar-name-${i}`"
              class="ui-input min-w-0 flex-1"
              type="text"
              maxlength="100"
              :value="source.name"
              data-testid="calendar-name"
              @input="change(i, { name: ($event.target as HTMLInputElement).value })"
            />
            <button
              v-if="sources.length > 1"
              type="button"
              class="grid size-8 shrink-0 cursor-pointer place-items-center text-muted hover:text-ink pointer-coarse:size-11"
              :aria-label="$t('pages.calendar.remove')"
              :title="$t('pages.calendar.remove')"
              data-testid="calendar-remove"
              @click="sources = sources.filter((_, j) => j !== i)"
            >
              <X :size="16" />
            </button>
          </div>
        </div>
        <label class="ui-field">
          <span class="ui-label">{{ $t('pages.calendar.address') }}</span>
          <input
            class="ui-input"
            type="text"
            inputmode="url"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            maxlength="2048"
            :value="source.url"
            :aria-invalid="(!!source.url && !calendarUrl(source.url)) || undefined"
            data-testid="calendar-url"
            @input="change(i, { url: ($event.target as HTMLInputElement).value })"
          />
        </label>
      </li>
    </ul>
    <button
      v-if="sources.length < MAX"
      type="button"
      class="ui-button ui-button--sm self-start"
      data-testid="calendar-add"
      @click="add"
    >
      <Plus :size="16" />{{ $t('pages.calendar.add') }}
    </button>
  </div>
</template>
