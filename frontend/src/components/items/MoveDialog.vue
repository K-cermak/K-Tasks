<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRightLeft } from '@lucide/vue'
import { moveItems } from '@/actions'
import { moveLoss } from '@/db/items'
import type { LocalDataset, LocalItem } from '@/db/schema'
import { useLibraryStore } from '@/stores/library'
import UiButton from '@/components/ui/UiButton.vue'
import UiSheet from '@/components/ui/UiSheet.vue'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'

/**
 * Move to…: the datasets an item can go to, and before a move that would drop values, a
 * confirmation that names them (SPEC 5.5, 8.4).
 */
const props = defineProps<{ item: LocalItem }>()
const emit = defineEmits<{ moved: [] }>()
const open = defineModel<boolean>('open', { required: true })
const library = useLibraryStore()

const targets = computed(() => library.active.filter((d) => d.id !== props.item.dataset_id))
const target = ref<LocalDataset | null>(null)
const lost = ref<string[]>([])
watch(open, (value) => {
  if (value) target.value = null
})

async function choose(dataset: LocalDataset): Promise<void> {
  const loss = await moveLoss(props.item.id, dataset.id)
  if (!loss.length) return move(dataset)
  lost.value = loss
  target.value = dataset
}

async function move(dataset: LocalDataset): Promise<void> {
  open.value = false
  emit('moved')
  await moveItems([props.item.id], dataset)
}
</script>

<template>
  <UiSheet
    v-model:open="open"
    :title="
      target
        ? $t('items.moveTitle', { title: item.title || $t('items.untitled'), name: target.name })
        : $t('items.moveTo')
    "
  >
    <div v-if="target" class="flex flex-col gap-4" data-testid="move-confirm">
      <p>{{ $t('items.moveKeeps') }}</p>
      <div class="ui-notice ui-notice--warning">
        <ArrowRightLeft :size="16" class="ui-notice__icon" />
        <div>
          {{ $t('items.moveDrops', { name: target.name }) }}
          <b data-testid="move-lost">{{ lost.join(', ') }}</b>
        </div>
      </div>
      <div class="ui-dialog__actions">
        <UiButton @click="target = null">{{ $t('common.back') }}</UiButton>
        <UiButton variant="primary" data-testid="move-ok" @click="move(target)">
          {{ $t('items.move') }}
        </UiButton>
      </div>
    </div>
    <div v-else class="flex flex-col" role="list">
      <button
        v-for="dataset in targets"
        :key="dataset.id"
        type="button"
        class="ui-menu-item w-full"
        :data-testid="`move-to-${dataset.name}`"
        @click="choose(dataset)"
      >
        <DatasetIcon :icon="dataset.icon" :color="dataset.color" :size="16" />
        <span class="min-w-0 flex-1 truncate text-start">{{ dataset.name }}</span>
      </button>
      <p v-if="!targets.length" class="ui-meta">{{ $t('items.noOtherDataset') }}</p>
    </div>
  </UiSheet>
</template>
