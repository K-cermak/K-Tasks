<script setup lang="ts">
import { ref, watch } from 'vue'
import { addItem } from '@/db/items'
import { useSyncStore } from '@/stores/sync'
import UiButton from '@/components/ui/UiButton.vue'
import UiSheet from '@/components/ui/UiSheet.vue'

/** The phone's way to add items (SPEC 6.2): one after another at the top, until closed. */
const props = defineProps<{ datasetId: string }>()
const open = defineModel<boolean>('open', { required: true })
const sync = useSyncStore()

const title = ref('')
let last: string | null = null
watch(open, (value) => {
  if (value) last = null
})

async function add(): Promise<void> {
  const text = title.value.trim()
  if (!text || !sync.hasRoom()) return
  title.value = ''
  last = await addItem(props.datasetId, { title: text, after: last })
}
</script>

<template>
  <UiSheet v-model:open="open" :title="$t('items.new')">
    <form class="flex flex-col gap-3" @submit.prevent="add">
      <input
        v-model="title"
        class="ui-input"
        :placeholder="$t('items.title')"
        :aria-label="$t('items.title')"
        maxlength="1000"
        enterkeyhint="done"
        autofocus
        data-testid="add-item-title"
      />
      <div class="flex justify-end gap-2">
        <UiButton @click="open = false">{{ $t('common.close') }}</UiButton>
        <UiButton type="submit" variant="primary" :disabled="!title.trim()">
          {{ $t('items.addButton') }}
        </UiButton>
      </div>
    </form>
  </UiSheet>
</template>
