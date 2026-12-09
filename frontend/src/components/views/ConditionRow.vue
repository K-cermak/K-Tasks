<script setup lang="ts">
import { computed } from 'vue'
import { Trash2 } from '@lucide/vue'
import type { LocalOption } from '@/db/schema'
import { conditionsFor, valueKind } from '@/query/catalog'
import type { Condition } from '@/query/filter'
import { colorVar } from '@/palette'
import type { Ref } from './refs'

/** One filter condition: what, how and the value compared with (SPEC 4.8, 6.1). */
const props = defineProps<{
  condition: Condition
  refs: Ref[]
  options: LocalOption[]
}>()
const emit = defineEmits<{
  /** A change to the condition; `typed` ones are written after a pause. */
  set: [patch: Partial<Condition>, typed?: boolean]
  remove: []
}>()

const RELATIVE = [
  'today',
  'tomorrow',
  'yesterday',
  'this_week',
  'last_week',
  'next_week',
  'this_month',
  'last_month',
  'next_month',
  'this_year',
  'last_year',
  'next_year',
  'past_days',
  'next_days',
] as const

const type = computed(() => props.refs.find((r) => r.id === props.condition.prop)?.type ?? 'text')
const conditions = computed(() => conditionsFor(type.value))
const kind = computed(() => valueKind(props.condition.cond, type.value))

function defaultValue(cond: string, forType: string): unknown {
  const k = valueKind(cond, forType)
  if (k === 'none') return undefined
  if (k === 'options' || k === 'groups') return []
  if (k === 'date') return { rel: 'today' }
  if (k === 'number') return null
  return ''
}

function setProp(prop: string): void {
  const next = props.refs.find((r) => r.id === prop)?.type ?? 'text'
  const cond = conditionsFor(next)[0]!
  emit('set', { prop, cond, value: defaultValue(cond, next) })
}

function setCond(cond: string): void {
  const same = valueKind(cond, type.value) === kind.value
  emit('set', same ? { cond } : { cond, value: defaultValue(cond, type.value) })
}

type DateWanted = { date?: string; rel?: string; n?: number }
const date = computed(() => (props.condition.value ?? {}) as DateWanted)
const dateMode = computed(() => (date.value.date ? 'date' : (date.value.rel ?? 'today')))
function setDateMode(mode: string): void {
  const value =
    mode === 'date'
      ? { date: new Date().toISOString().slice(0, 10) }
      : mode === 'past_days' || mode === 'next_days'
        ? { rel: mode, n: 7 }
        : { rel: mode }
  emit('set', { value })
}

const chosen = computed(() =>
  Array.isArray(props.condition.value) ? (props.condition.value as string[]) : [],
)
function toggle(id: string): void {
  const list = chosen.value
  emit('set', { value: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] })
}

const control = 'ui-select h-8 min-h-8 py-0 text-label pointer-coarse:h-11'
const input = 'ui-input h-8 min-h-8 py-0 text-label pointer-coarse:h-11'
const toggleButton =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 border border-line px-2 text-meta aria-pressed:border-ink aria-pressed:bg-[color-mix(in_srgb,var(--ink)_6%,var(--bg))]'
</script>

<template>
  <div class="flex min-w-0 flex-1 flex-wrap items-start gap-1.5" data-testid="filter-condition">
    <select
      :class="[control, 'max-w-[40%] min-w-24']"
      :value="condition.prop"
      :aria-label="$t('views.filter.property')"
      data-testid="condition-prop"
      @change="setProp(($event.target as HTMLSelectElement).value)"
    >
      <option v-for="r in refs" :key="r.id" :value="r.id">{{ r.name }}</option>
    </select>
    <select
      :class="control"
      :value="condition.cond"
      :aria-label="$t('views.filter.condition')"
      data-testid="condition-cond"
      @change="setCond(($event.target as HTMLSelectElement).value)"
    >
      <option v-for="c in conditions" :key="c" :value="c">{{ $t(`views.conditions.${c}`) }}</option>
    </select>
    <input
      v-if="kind === 'text'"
      :class="[input, 'min-w-24 flex-1']"
      :value="condition.value as string"
      :aria-label="$t('views.filter.value')"
      data-testid="condition-value"
      @input="emit('set', { value: ($event.target as HTMLInputElement).value }, true)"
    />
    <input
      v-else-if="kind === 'number'"
      type="number"
      :class="[input, 'w-24']"
      :value="condition.value ?? ''"
      :aria-label="$t('views.filter.value')"
      data-testid="condition-value"
      @input="
        emit(
          'set',
          {
            value:
              ($event.target as HTMLInputElement).value === ''
                ? null
                : Number(($event.target as HTMLInputElement).value),
          },
          true,
        )
      "
    />
    <template v-else-if="kind === 'date'">
      <select
        :class="control"
        :value="dateMode"
        :aria-label="$t('views.filter.value')"
        @change="setDateMode(($event.target as HTMLSelectElement).value)"
      >
        <option value="date">{{ $t('views.relative.date') }}</option>
        <option v-for="r in RELATIVE" :key="r" :value="r">{{ $t(`views.relative.${r}`) }}</option>
      </select>
      <input
        v-if="date.date"
        type="date"
        :class="input"
        :value="date.date"
        :aria-label="$t('views.relative.date')"
        @change="emit('set', { value: { date: ($event.target as HTMLInputElement).value } })"
      />
      <input
        v-if="date.rel === 'past_days' || date.rel === 'next_days'"
        type="number"
        min="1"
        :class="[input, 'w-20']"
        :value="date.n ?? 7"
        :aria-label="$t('views.relative.days')"
        @input="
          emit(
            'set',
            {
              value: {
                rel: date.rel,
                n: Math.max(1, Number(($event.target as HTMLInputElement).value) || 1),
              },
            },
            true,
          )
        "
      />
    </template>
    <div v-else-if="kind === 'options'" class="flex flex-wrap gap-1">
      <button
        v-for="option in options"
        :key="option.id"
        type="button"
        :class="toggleButton"
        :aria-pressed="chosen.includes(option.id)"
        @click="toggle(option.id)"
      >
        <i class="size-2" :style="{ background: colorVar(option.color) }" />{{ option.name }}
      </button>
    </div>
    <div v-else-if="kind === 'groups'" class="flex flex-wrap gap-1">
      <button
        v-for="group in ['todo', 'progress', 'done']"
        :key="group"
        type="button"
        :class="toggleButton"
        :aria-pressed="chosen.includes(group)"
        @click="toggle(group)"
      >
        {{ $t(`views.statusGroups.${group}`) }}
      </button>
    </div>
    <button
      type="button"
      class="ui-icon-button ms-auto size-8"
      :aria-label="$t('views.filter.remove')"
      :title="$t('views.filter.remove')"
      data-testid="condition-remove"
      @click="emit('remove')"
    >
      <Trash2 :size="15" />
    </button>
  </div>
</template>
