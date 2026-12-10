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
const props = defineProps<{
  items: LocalItem[]
  /** Chosen already, as when an item is dropped on another dataset's block. */
  preset?: LocalDataset | null
}>()
const emit = defineEmits<{ moved: [] }>()
const open = defineModel<boolean>('open', { required: true })
const library = useLibraryStore()

const targets = computed(() =>
  library.active.filter((d) => props.items.some((i) => i.dataset_id !== d.id)),
)
const target = ref<LocalDataset | null>(null)
const lost = ref<string[]>([])
watch(
  open,
  (value) => {
    if (!value) return
    target.value = null
    if (props.preset) void choose(props.preset)
  },
  { immediate: true },
)

async function choose(dataset: LocalDataset): Promise<void> {
  const moving = props.items.filter((i) => i.dataset_id !== dataset.id)
  const loss = [
    ...new Set((await Promise.all(moving.map((i) => moveLoss(i.id, dataset.id)))).flat()),
  ]
  if (!loss.length) return move(dataset)
  lost.value = loss
  target.value = dataset
}

async function move(dataset: LocalDataset): Promise<void> {
  open.value = false
  emit('moved')
  await moveItems(
    props.items.filter((i) => i.dataset_id !== dataset.id).map((i) => i.id),
    dataset,
  )
}
</script>

<template>
  <UiSheet
    v-model:open="open"
    :title="
      target
        ? items.length === 1
          ? $t('items.moveTitle', {
              title: items[0]!.title || $t('items.untitled'),
              name: target.name,
            })
          : $t('items.moveManyTitle', { count: items.length, name: target.name }, items.length)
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
