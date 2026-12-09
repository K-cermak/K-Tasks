<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useDataset } from '@/composables/useDataset'
import { update } from '@/db/repo'
import type { LocalItem } from '@/db/schema'
import { applyChange, isChange } from '@/db/outbox'
import { READ_ONLY } from '@/db/values'
import UiButton from '@/components/ui/UiButton.vue'
import UiSheet from '@/components/ui/UiSheet.vue'
import ValueEditor from './ValueEditor.vue'

/** Set property… of the selection bar: one value for a property of every selected item (8.4). */
const props = defineProps<{ items: LocalItem[] }>()
const emit = defineEmits<{ done: [] }>()
const open = defineModel<boolean>('open', { required: true })

const data = useDataset(() => props.items[0]?.dataset_id)
const editable = computed(() => data.properties.value.filter((p) => !READ_ONLY.has(p.type)))
const chosen = ref<string>('')
const draft = ref<unknown>(null)
watch(open, (value) => {
  if (!value) return
  chosen.value = editable.value[0]?.id ?? ''
  draft.value = null
})
watch(chosen, () => (draft.value = null))
const property = computed(() => editable.value.find((p) => p.id === chosen.value))

// The editor shows the value being chosen as if it belonged to an item.
const preview = computed(() => ({
  ...props.items[0]!,
  values: draft.value === null ? {} : { [chosen.value]: draft.value },
}))
function take(value: unknown): void {
  draft.value = isChange(value) ? applyChange((draft.value as string[] | null) ?? [], value) : value
}

async function apply(): Promise<void> {
  const value = Array.isArray(draft.value) && !draft.value.length ? null : draft.value
  for (const item of props.items) {
    await update('item', item.id, { [`value:${chosen.value}`]: value })
  }
  open.value = false
  emit('done')
}
</script>

<template>
  <UiSheet v-model:open="open" :title="$t('selection.setProperty')">
    <div class="flex flex-col gap-4" data-testid="set-property">
      <label class="ui-field">
        <span class="ui-label">{{ $t('properties.name') }}</span>
        <select v-model="chosen" class="ui-select">
          <option v-for="p in editable" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <div v-if="property" class="ui-field">
        <span class="ui-label">{{ $t('selection.value') }}</span>
        <ValueEditor
          :key="property.id"
          :property="property"
          :item="preview"
          :options="data.optionsOf.value.get(property.id) ?? []"
          :take="take"
        />
      </div>
      <div class="ui-dialog__actions">
        <UiButton @click="open = false">{{ $t('common.cancel') }}</UiButton>
        <UiButton
          variant="primary"
          :disabled="!property"
          data-testid="set-property-apply"
          @click="apply"
        >
          {{ $t('selection.apply', { count: items.length }, items.length) }}
        </UiButton>
      </div>
    </div>
  </UiSheet>
</template>
