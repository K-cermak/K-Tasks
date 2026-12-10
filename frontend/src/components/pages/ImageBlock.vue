<script setup lang="ts">
import { ref, watch } from 'vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { update } from '@/db/repo'
import type { LocalBlock } from '@/db/schema'
import ImageViewer from '@/components/images/ImageViewer.vue'
import StoredImage from '@/components/images/StoredImage.vue'

/**
 * An image block (SPEC 7.6): the picture cover-fitted into the block's height, the caption under
 * it, edited in place. Tapping the picture opens the image viewer.
 */
const props = defineProps<{ block: LocalBlock; height: number; stretch: boolean }>()

const caption = ref(props.block.caption)
let focused = false
const save = useDebouncedSave(async () => {
  if (caption.value !== props.block.caption) {
    await update('block', props.block.id, { caption: caption.value })
  }
})
watch(
  () => props.block.caption,
  (value) => {
    if (!focused && !save.pending()) caption.value = value
  },
)
function blur(): void {
  focused = false
  save.flush()
}

const viewing = ref<number | null>(null)
const image = () => ({
  id: props.block.id,
  blob_hash: props.block.blob_hash ?? '',
  width: props.block.image_width ?? 1,
  height: props.block.image_height ?? 1,
})
</script>

<template>
  <div class="relative flex min-h-0 flex-1 flex-col">
    <div
      class="absolute inset-x-0 top-0 z-[1] flex items-center justify-between p-1 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/block:opacity-100 [@media(hover:hover)]:group-hover/block:opacity-100"
    >
      <span class="bg-[color-mix(in_srgb,var(--bg)_85%,transparent)]"><slot name="grip" /></span>
      <span class="bg-[color-mix(in_srgb,var(--bg)_85%,transparent)]"><slot name="menu" /></span>
    </div>
    <StoredImage
      v-if="block.blob_hash"
      :hash="block.blob_hash"
      :width="image().width"
      :height="image().height"
      fill
      :class="stretch ? 'flex-1' : 'shrink-0'"
      :style="stretch ? { minHeight: `${height}px` } : { height: `${height}px` }"
      :open-label="block.caption || $t('images.viewer')"
      data-testid="image-block"
      @open="viewing = 0"
    />
    <input
      v-model="caption"
      class="ui-meta w-full border-t border-line bg-transparent px-3 py-2 outline-none placeholder:text-faint"
      :class="
        !caption &&
        '[@media(hover:hover)]:hidden [@media(hover:hover)]:group-focus-within/block:block [@media(hover:hover)]:group-hover/block:block'
      "
      maxlength="500"
      :placeholder="$t('pages.captionPlaceholder')"
      :aria-label="$t('pages.caption')"
      data-testid="image-caption"
      @focus="focused = true"
      @input="save.schedule"
      @blur="blur"
      @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
    />
    <ImageViewer v-model:index="viewing" :images="[image()]" />
  </div>
</template>
