<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ImageDown } from '@lucide/vue'
import { db } from '@/db/schema'
import { acquireUrl, releaseUrl } from '@/images/urls'
import { useLiveQuery } from '@/composables/useLiveQuery'
import { useSyncStore } from '@/stores/sync'

/**
 * One stored image, from K-Notes. A lazy image gets its object URL only while it is on screen;
 * until its bytes are here it is a placeholder, with the image's aspect ratio unless it fills a
 * box of its own, and with "Download image" while images download on demand.
 */
const props = defineProps<{
  hash: string
  width: number
  height: number
  lazy?: boolean
  fit?: 'cover' | 'contain'
  /** Fills the size its parent gives it instead of taking the image's aspect ratio. */
  fill?: boolean
  /** Makes the image a button with this label, which emits open. */
  openLabel?: string
}>()
const emit = defineEmits<{ open: [] }>()

const sync = useSyncStore()
const root = ref<HTMLElement | null>(null)
const visible = ref(!props.lazy)
const stored = useLiveQuery(
  () => db.blobs.get(props.hash),
  undefined,
  () => props.hash,
)
const url = ref<string | null>(null)
let held: string | null = null

function release(): void {
  if (held) releaseUrl(held)
  held = null
  url.value = null
}

watch(
  [visible, stored],
  ([isVisible, blob]) => {
    if (isVisible && blob && held === blob.hash) return
    release()
    if (!isVisible || !blob) return
    held = blob.hash
    url.value = acquireUrl(blob.hash, blob.blob)
  },
  { immediate: true },
)

let observer: IntersectionObserver | null = null
onMounted(() => {
  if (!props.lazy || !root.value) return
  observer = new IntersectionObserver(
    ([entry]) => {
      visible.value = entry?.isIntersecting ?? false
    },
    { rootMargin: '300px 0px' },
  )
  observer.observe(root.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  release()
})
</script>

<template>
  <div
    ref="root"
    class="relative overflow-hidden bg-[color-mix(in_srgb,var(--ink)_7%,transparent)]"
    :style="fill ? undefined : { aspectRatio: `${width} / ${height}` }"
    data-testid="stored-image"
    :data-loaded="!!url"
  >
    <button
      v-if="url && openLabel"
      type="button"
      class="absolute inset-0 block size-full cursor-pointer"
      :aria-label="openLabel"
      :title="openLabel"
      @click="emit('open')"
    >
      <img
        :src="url"
        alt=""
        draggable="false"
        class="block size-full"
        :class="fit === 'contain' ? 'object-contain' : 'object-cover'"
      />
    </button>
    <img
      v-else-if="url"
      :src="url"
      alt=""
      draggable="false"
      class="absolute inset-0 block size-full"
      :class="fit === 'contain' ? 'object-contain' : 'object-cover'"
    />
    <button
      v-else-if="visible && stored === undefined"
      type="button"
      class="absolute inset-0 grid cursor-pointer place-items-center text-faint hover:text-muted"
      :aria-label="$t('images.download')"
      :title="$t('images.download')"
      @click.stop="sync.downloadBlob(hash)"
    >
      <ImageDown :size="22" />
    </button>
  </div>
</template>
