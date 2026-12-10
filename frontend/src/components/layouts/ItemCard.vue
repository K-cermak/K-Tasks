<script setup lang="ts">
import { computed } from 'vue'
import { ListChecks, Star } from '@lucide/vue'
import type { LocalAttachment, LocalItem, LocalOption, LocalProperty } from '@/db/schema'
import StoredImage from '@/components/images/StoredImage.vue'
import ValueView from '@/components/items/ValueView.vue'

/**
 * An item as a card on a board or in a gallery (SPEC 6.4, 6.5): the title, the visible properties
 * and the count of subtasks, under the cover when the view shows covers. A gallery shows the whole
 * picture; a board a strip of it, so its columns stay easy to scan.
 */
const props = defineProps<{
  item: LocalItem
  visible: LocalProperty[]
  options: Map<string, LocalOption>
  dueId: string | null
  subtasks?: { done: number; all: number }
  size: 'small' | 'medium' | 'large'
  selected: boolean
  current: boolean
  today: string
  cover?: LocalAttachment
  /** A fixed height for the cover, cropping it; the picture's own proportions otherwise. */
  coverHeight?: number
}>()

const meta = computed(() =>
  props.visible.filter((p) => {
    const v = props.item.values[p.id]
    return (
      ['created', 'edited', 'completed'].includes(p.type) ||
      (v !== undefined && v !== null && v !== '' && v !== false)
    )
  }),
)
</script>

<template>
  <article
    class="flex cursor-pointer flex-col gap-1.5 border border-line bg-bg text-start hover:border-line-hover"
    :class="[
      size === 'small' ? 'p-2.5' : size === 'large' ? 'p-4' : 'p-3',
      (current || selected) && 'bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))]',
      selected && 'outline outline-1 -outline-offset-1 outline-accent',
    ]"
    :data-item="item.id"
    :data-title="item.title"
    :data-masonry-key="item.id"
  >
    <StoredImage
      v-if="cover"
      :hash="cover.blob_hash"
      :width="cover.width!"
      :height="cover.height!"
      lazy
      :fill="!!coverHeight"
      class="shrink-0"
      :class="[
        size === 'small' ? '-mx-2.5 -mt-2.5' : size === 'large' ? '-mx-4 -mt-4' : '-mx-3 -mt-3',
        !coverHeight && 'max-h-[480px]',
      ]"
      :style="coverHeight ? { height: `${coverHeight}px` } : undefined"
      data-testid="card-cover"
    />
    <div
      class="flex items-start gap-1.5 font-medium"
      :class="[size === 'large' && 'text-base', item.done === 1 && 'text-muted']"
    >
      <span class="min-w-0 flex-1 break-words" :class="!item.title && 'text-faint'">
        {{ item.title || $t('items.untitled') }}
      </span>
      <Star v-if="item.starred" :size="13" class="mt-0.5 shrink-0 fill-current text-muted" />
    </div>
    <div v-if="meta.length || subtasks" class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <ValueView
        v-for="property in meta"
        :key="property.id"
        :property="property"
        :item="item"
        :options="options"
        :due="property.id === dueId && item.done !== 1"
        named
        :today="today"
      />
      <span
        v-if="subtasks"
        class="inline-flex items-center gap-1 text-meta text-muted tabular-nums"
        :aria-label="$t('items.subtaskCount', { done: subtasks.done, all: subtasks.all })"
      >
        <ListChecks :size="13" />{{ subtasks.done }}/{{ subtasks.all }}
      </span>
    </div>
  </article>
</template>
