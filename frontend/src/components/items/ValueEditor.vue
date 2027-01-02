<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Clock, ExternalLink, Star, X } from '@lucide/vue'
import { formatMoment, type NumberConfig } from '@/display'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { update } from '@/db/repo'
import type { LocalItem, LocalOption, LocalProperty } from '@/db/schema'
import {
  numberText,
  parseNumber,
  validEmail,
  validPhone,
  validUrl,
  type DateValue,
} from '@/db/values'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import NumberGauge from './NumberGauge.vue'
import OptionChip from './OptionChip.vue'
import OptionPicker from './OptionPicker.vue'

/** A property value of an item, edited in place in the detail (SPEC 8.4). */
const props = defineProps<{
  property: LocalProperty
  item: LocalItem
  options: LocalOption[]
  readonly?: boolean
  /** Takes the value instead of writing it to the item, as Set property does for several items. */
  take?: (value: unknown) => unknown
  /** Nothing shown for no value, as in a table cell. */
  bare?: boolean
}>()

const field = `value:${props.property.id}`
const value = computed(() => props.item.values[props.property.id])
const type = computed(() => props.property.type)
const config = computed(() => props.property.config as Record<string, unknown>)

async function write(next: unknown): Promise<void> {
  if (props.take) props.take(next)
  else await update('item', props.item.id, { [field]: next })
}

// Text-like values: saved as typed, an empty field clears the value.
const TEXTUAL = ['text', 'url', 'email', 'phone', 'number']
const text = ref('')
let focused = false
/** Leaving a field saves it; an entry that is not valid goes back to the stored value. */
function setFocus(value: boolean): void {
  focused = value
  if (value) return
  textSave.flush()
  if (!valid.value) text.value = shownText()
}
function shownText(): string {
  const v = value.value
  if (v === undefined || v === null) return ''
  if (type.value === 'number') return typeof v === 'number' ? numberText(v) : ''
  return typeof v === 'string' ? v : ''
}
watch(
  value,
  () => {
    if (!focused && !textSave.pending()) text.value = shownText()
  },
  { immediate: false },
)
const valid = computed(() => {
  const t = text.value.trim()
  if (!t) return true
  if (type.value === 'url') return validUrl(t)
  if (type.value === 'email') return validEmail(t)
  if (type.value === 'phone') return validPhone(t)
  if (type.value === 'number') return parseNumber(t) !== null
  return true
})
const textSave = useDebouncedSave(async () => {
  const t = type.value === 'text' ? text.value : text.value.trim()
  if (!valid.value) return
  if (type.value === 'number') {
    const n = t ? parseNumber(t) : null
    if (n !== value.value) await write(n)
    return
  }
  const next = t.trim() ? t : null
  if (next !== (value.value ?? null)) await write(next)
})
text.value = shownText()

const link = computed(() => {
  const v = value.value
  if (typeof v !== 'string' || !v) return null
  if (type.value === 'url' && validUrl(v)) return v
  if (type.value === 'email') return `mailto:${v}`
  if (type.value === 'phone') return `tel:${v.replace(/[^\d+]/g, '')}`
  return null
})

// Options.
const chosen = computed(() => {
  const v = value.value
  return Array.isArray(v) ? (v as string[]) : typeof v === 'string' ? [v] : []
})
const chosenOptions = computed(() =>
  chosen.value.flatMap((id) => props.options.find((o) => o.id === id) ?? []),
)
function toggle(id: string, on: boolean): void {
  if (type.value === 'multi') {
    void write(on ? { add: [id], remove: [] } : { add: [], remove: [id] })
  } else {
    void write(on ? id : null)
  }
}

// Dates: a date, an optional time, and an end where the property allows a range.
const date = computed(() =>
  type.value === 'date' ? (value.value as DateValue | undefined) : undefined,
)
const withTime = ref(false)
watch(
  date,
  (d) => {
    if (d) withTime.value = d.start.length > 10
  },
  { immediate: true },
)
function setDate(part: 'start' | 'end', day: string, time: string): void {
  const current = date.value
  if (!day) {
    if (part === 'start') void write(null)
    else if (current) void write({ start: current.start })
    return
  }
  const stamp = withTime.value ? `${day}T${time || '09:00'}` : day
  const next: DateValue = current ? { ...current } : { start: stamp }
  next[part] = stamp
  if (part === 'start' && next.end && (next.end.length !== stamp.length || next.end < stamp)) {
    delete next.end
  }
  void write(next)
}
/** The whole field opens the browser's picker, whose own icon is hidden to leave room. */
function openPicker(event: MouseEvent): void {
  const field = event.target as HTMLInputElement
  if (props.readonly) return
  try {
    field.showPicker()
  } catch {
    // Not allowed outside a user gesture or in some frames; the field still takes typing.
  }
}
function toggleTime(on: boolean): void {
  withTime.value = on
  const current = date.value
  if (!current) return
  const convert = (s: string) => (on ? `${s.slice(0, 10)}T09:00` : s.slice(0, 10))
  void write({
    start: convert(current.start),
    ...(current.end ? { end: convert(current.end) } : {}),
  })
}

const time = computed(() => {
  const field = { created: 'created_at', edited: 'updated_at', completed: 'completed_at' } as const
  const key = field[type.value as keyof typeof field]
  return key ? props.item[key] : undefined
})

const input =
  'min-w-0 flex-1 bg-transparent py-1 outline-none placeholder:text-faint aria-invalid:text-danger'
</script>

<template>
  <span v-if="time !== undefined" class="text-muted tabular-nums">
    {{ time ? formatMoment(time) : '' }}
  </span>

  <UiCheckbox
    v-else-if="type === 'checkbox'"
    :model-value="value === true"
    :disabled="readonly"
    :aria-label="property.name"
    @update:model-value="(v) => write(v === true ? true : null)"
  />

  <div v-else-if="TEXTUAL.includes(type)" class="flex w-full min-w-0 items-center gap-1">
    <textarea
      v-if="type === 'text'"
      v-model="text"
      :class="[input, 'field-sizing-content resize-none']"
      rows="1"
      :readonly="readonly"
      :placeholder="$t('values.empty')"
      :aria-label="property.name"
      maxlength="10000"
      @input="textSave.schedule"
      @focus="setFocus(true)"
      @blur="setFocus(false)"
    />
    <input
      v-else
      v-model="text"
      :class="[input, type === 'number' && 'tabular-nums']"
      :type="
        type === 'email' ? 'email' : type === 'phone' ? 'tel' : type === 'url' ? 'url' : 'text'
      "
      :inputmode="type === 'number' ? 'decimal' : undefined"
      :readonly="readonly"
      :placeholder="$t('values.empty')"
      :aria-label="property.name"
      :aria-invalid="!valid || undefined"
      @input="textSave.schedule"
      @focus="setFocus(true)"
      @blur="setFocus(false)"
      @keydown.enter.prevent="textSave.flush"
    />
    <span
      v-if="type === 'number' && (config.unit || config.format !== 'number')"
      class="text-muted"
    >
      {{
        config.format === 'percent'
          ? '%'
          : config.format === 'currency'
            ? config.currency
            : config.unit
      }}
    </span>
    <NumberGauge
      v-if="
        type === 'number' && typeof value === 'number' && (config.display ?? 'number') !== 'number'
      "
      :value="value"
      :config="config as NumberConfig"
      :class="config.display === 'bar' && 'w-24'"
    />
    <a
      v-if="link"
      :href="link"
      target="_blank"
      rel="noopener noreferrer"
      class="ui-icon-button size-7 shrink-0"
      :aria-label="$t('values.openLink')"
      :title="$t('values.openLink')"
    >
      <ExternalLink :size="14" />
    </a>
  </div>

  <div v-else-if="type === 'date'" class="flex flex-wrap items-center gap-x-2 gap-y-1">
    <!-- Empty, a date field shows the browser's format mask, or nothing at all on iOS; it says
         Empty like every other value instead, until it has focus. Muted rather than faint: this is
         text, which needs the contrast a placeholder is not checked for. -->
    <span class="relative inline-grid">
      <input
        type="date"
        class="value-date peer bg-transparent py-1 tabular-nums outline-none"
        :class="!date && 'text-transparent focus:text-ink'"
        :value="date?.start.slice(0, 10) ?? ''"
        :readonly="readonly"
        :aria-label="property.name"
        data-testid="date-start"
        @click="openPicker"
        @change="
          (e) => setDate('start', (e.target as HTMLInputElement).value, date?.start.slice(11) ?? '')
        "
      />
      <span
        v-if="!date"
        class="pointer-events-none absolute inset-y-0 start-0 flex items-center text-muted peer-focus:hidden"
        aria-hidden="true"
        >{{ $t('values.empty') }}</span
      >
    </span>
    <input
      v-if="withTime && date"
      type="time"
      class="value-date bg-transparent py-1 tabular-nums outline-none"
      :value="date.start.slice(11, 16)"
      :readonly="readonly"
      :aria-label="$t('values.time')"
      @click="openPicker"
      @change="
        (e) => setDate('start', date!.start.slice(0, 10), (e.target as HTMLInputElement).value)
      "
    />
    <template v-if="config.range && date">
      <span class="text-muted">–</span>
      <input
        type="date"
        class="value-date bg-transparent py-1 tabular-nums outline-none"
        :value="date.end?.slice(0, 10) ?? ''"
        :min="date.start.slice(0, 10)"
        :readonly="readonly"
        :aria-label="$t('values.end')"
        @click="openPicker"
        @change="
          (e) =>
            setDate(
              'end',
              (e.target as HTMLInputElement).value,
              date?.end?.slice(11) ?? date?.start.slice(11) ?? '',
            )
        "
      />
      <input
        v-if="withTime && date.end"
        type="time"
        class="value-date bg-transparent py-1 tabular-nums outline-none"
        :value="date.end.slice(11, 16)"
        :readonly="readonly"
        :aria-label="$t('values.endTime')"
        @click="openPicker"
        @change="
          (e) => setDate('end', date!.end!.slice(0, 10), (e.target as HTMLInputElement).value)
        "
      />
    </template>
    <button
      v-if="date && !readonly"
      type="button"
      class="ui-icon-button size-7"
      :class="withTime ? 'text-ink' : 'text-muted'"
      :aria-label="$t('values.withTime')"
      :aria-pressed="withTime"
      :title="$t('values.withTime')"
      data-testid="date-time-toggle"
      @click="toggleTime(!withTime)"
    >
      <Clock :size="14" />
    </button>
    <button
      v-if="date && !readonly"
      type="button"
      class="ui-icon-button size-7"
      :aria-label="$t('values.clear')"
      :title="$t('values.clear')"
      @click="write(null)"
    >
      <X :size="14" />
    </button>
  </div>

  <OptionPicker
    v-else-if="['select', 'status', 'multi'].includes(type) && !readonly"
    :property="property"
    :options="options"
    :chosen="chosen"
    :label="property.name"
    @toggle="toggle"
    @clear="write(null)"
  >
    <button
      type="button"
      class="flex min-h-7 w-full min-w-0 cursor-pointer flex-wrap items-center gap-1 text-start"
      :aria-label="property.name"
      :data-testid="`value-${property.name}`"
    >
      <OptionChip
        v-for="option in chosenOptions"
        :key="option.id"
        :name="option.name"
        :color="option.color"
      />
      <span v-if="!chosenOptions.length && !bare" class="text-faint">{{ $t('values.empty') }}</span>
    </button>
  </OptionPicker>

  <span v-else-if="['select', 'status', 'multi'].includes(type)" class="flex flex-wrap gap-1">
    <OptionChip
      v-for="option in chosenOptions"
      :key="option.id"
      :name="option.name"
      :color="option.color"
    />
  </span>

  <div
    v-else-if="type === 'rating'"
    class="flex items-center"
    role="radiogroup"
    :aria-label="property.name"
  >
    <button
      v-for="n in 5"
      :key="n"
      type="button"
      role="radio"
      :aria-checked="value === n"
      :aria-label="$t('values.rating', { n })"
      :disabled="readonly"
      class="grid size-7 cursor-pointer place-items-center"
      :class="typeof value === 'number' && n <= value ? 'text-ink' : 'text-line-hover'"
      @click="write(value === n ? null : n)"
    >
      <Star :size="16" :class="typeof value === 'number' && n <= value && 'fill-current'" />
    </button>
  </div>
</template>
