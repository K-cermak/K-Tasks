<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Bell, X } from '@lucide/vue'
import { formatClock } from '@/display'
import {
  DAY_PRESETS,
  MAX_DAYS,
  MAX_REMINDERS,
  TIMED_PRESETS,
  addReminder,
  describeReminder,
  forForm,
  fromUnit,
  sameReminder,
  type Reminder,
  type ReminderWords,
  type TimedUnit,
} from '@/reminders'
import UiButton from '@/components/ui/UiButton.vue'

/**
 * The reminders of one form of due value, as in K-Calendar: common ones, or a custom one. The list
 * keeps the reminders of the other form untouched (SPEC 4.8).
 */
const props = defineProps<{ timed: boolean; readonly?: boolean }>()
const model = defineModel<Reminder[]>({ required: true })

const i18n = useI18n()
const words = computed<ReminderWords>(() => ({
  t: (key, values, plural) =>
    plural === undefined ? i18n.t(key, values ?? {}) : i18n.t(key, values ?? {}, plural),
  time: formatClock,
}))

const shown = computed(() => forForm(model.value, props.timed))
const presets = computed(() =>
  (props.timed ? TIMED_PRESETS : DAY_PRESETS).filter(
    (p) => !shown.value.some((r) => sameReminder(r, p)),
  ),
)
const choice = ref('')
const custom = ref(false)
const amount = ref(2)
const unit = ref<TimedUnit>('hours')
const days = ref(1)
const time = ref('09:00')

function add(reminder: Reminder): void {
  model.value = addReminder(model.value, reminder)
}

function pick(): void {
  if (choice.value === 'custom') custom.value = true
  else if (choice.value !== '') add(JSON.parse(choice.value) as Reminder)
  choice.value = ''
}

function addCustom(): void {
  add(
    props.timed
      ? { before: fromUnit(amount.value, unit.value) }
      : {
          days: Math.min(Math.max(Math.round(days.value), 0), MAX_DAYS),
          at: time.value || '09:00',
        },
  )
  custom.value = false
}

function remove(reminder: Reminder): void {
  model.value = model.value.filter((r) => !sameReminder(r, reminder))
}
</script>

<template>
  <div class="flex flex-col gap-1" data-testid="reminders">
    <ul v-if="shown.length" class="flex flex-col">
      <li
        v-for="reminder in shown"
        :key="JSON.stringify(reminder)"
        class="flex min-h-8 items-center gap-1.5 text-label"
        data-testid="reminder"
      >
        <Bell :size="13" class="shrink-0 text-muted" />
        <span class="min-w-0 flex-1">{{ describeReminder(reminder, words) }}</span>
        <button
          v-if="!readonly"
          type="button"
          class="ui-hit grid size-7 shrink-0 cursor-pointer place-items-center text-muted hover:text-ink"
          :aria-label="$t('reminders.remove')"
          :title="$t('reminders.remove')"
          @click="remove(reminder)"
        >
          <X :size="14" />
        </button>
      </li>
    </ul>
    <p v-else-if="readonly" class="ui-meta flex items-center gap-1">
      <Bell :size="13" />{{ $t('reminders.none') }}
    </p>
    <template v-if="!readonly">
      <select
        v-if="model.length < MAX_REMINDERS && !custom"
        v-model="choice"
        class="ui-select h-8! min-h-8! max-w-full min-w-0! self-start text-label"
        :aria-label="$t('reminders.add')"
        data-testid="reminder-add"
        @change="pick"
      >
        <option value="" disabled>{{ $t('reminders.add') }}</option>
        <option
          v-for="preset in presets"
          :key="JSON.stringify(preset)"
          :value="JSON.stringify(preset)"
        >
          {{ describeReminder(preset, words) }}
        </option>
        <option value="custom">{{ $t('reminders.custom') }}</option>
      </select>
      <div v-if="custom" class="flex flex-wrap items-center gap-2 text-label">
        <template v-if="timed">
          <input
            v-model.number="amount"
            type="number"
            min="0"
            max="999"
            class="ui-input h-8! w-20!"
            :aria-label="$t('reminders.amount')"
            data-testid="reminder-amount"
          />
          <select
            v-model="unit"
            class="ui-select h-8! min-w-28!"
            :aria-label="$t('reminders.unitLabel')"
          >
            <option v-for="u in ['minutes', 'hours', 'days'] as const" :key="u" :value="u">
              {{ $t(`reminders.unit.${u}`) }}
            </option>
          </select>
          <span class="text-muted">{{ $t('reminders.beforeWord') }}</span>
        </template>
        <template v-else>
          <input
            v-model.number="days"
            type="number"
            min="0"
            :max="MAX_DAYS"
            class="ui-input h-8! w-20!"
            :aria-label="$t('reminders.daysLabel')"
            data-testid="reminder-days"
          />
          <span class="text-muted">{{ $t('reminders.daysBeforeAt') }}</span>
          <input
            v-model="time"
            type="time"
            class="ui-input h-8! w-32!"
            :aria-label="$t('reminders.at')"
            data-testid="reminder-time"
          />
        </template>
        <UiButton size="sm" data-testid="reminder-custom-add" @click="addCustom">
          {{ $t('common.add') }}
        </UiButton>
        <UiButton size="sm" variant="ghost" @click="custom = false">
          {{ $t('common.cancel') }}
        </UiButton>
      </div>
    </template>
  </div>
</template>
