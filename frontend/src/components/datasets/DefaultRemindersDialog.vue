<script setup lang="ts">
import { computed } from 'vue'
import type { Reminder } from '@/reminders'
import { update } from '@/db/repo'
import type { LocalDataset } from '@/db/schema'
import UiSheet from '@/components/ui/UiSheet.vue'
import ReminderField from '@/components/items/ReminderField.vue'

/** The reminders an item of the dataset gets when it first gets a due date (SPEC 10). */
const props = defineProps<{ dataset: LocalDataset }>()
const open = defineModel<boolean>('open', { required: true })

const reminders = computed({
  get: () => props.dataset.default_reminders as Reminder[],
  set: (value: Reminder[]) =>
    void update('dataset', props.dataset.id, { default_reminders: value }),
})
</script>

<template>
  <UiSheet v-model:open="open" :title="$t('reminders.defaultsTitle')">
    <div class="flex flex-col gap-5" data-testid="default-reminders">
      <p class="text-muted">{{ $t('reminders.defaultsIntro') }}</p>
      <div class="flex flex-col gap-1.5">
        <span class="ui-label">{{ $t('reminders.withTime') }}</span>
        <ReminderField v-model="reminders" timed />
      </div>
      <div class="flex flex-col gap-1.5">
        <span class="ui-label">{{ $t('reminders.withDate') }}</span>
        <ReminderField v-model="reminders" :timed="false" />
      </div>
    </div>
  </UiSheet>
</template>
