<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { ChevronLeft, ChevronRight, X } from '@lucide/vue'
import StoredImage from './StoredImage.vue'
import { useBackDismiss } from '@/composables/useBackDismiss'
import { reducedMotion } from '@/composables/useSwipe'
import { allowZoom } from '@/zoom'

/** An image as stored: an image attachment, or the picture of an image block. */
interface ViewedImage {
  id: string
  blob_hash: string
  width: number
  height: number
}

/** Images one at a time over everything else, with arrows between them (from K-Notes). */
const props = defineProps<{ images: ViewedImage[] }>()
const index = defineModel<number | null>('index', { required: true })

const current = computed(() => (index.value === null ? undefined : props.images[index.value]))
const count = computed(() => props.images.length)
useBackDismiss(
  () => !!current.value,
  () => {
    index.value = null
  },
)

// The rest of the app does not zoom, but a photo often needs a closer look.
let releaseZoom: (() => void) | null = null
watch(
  () => !!current.value,
  (open) => {
    if (open) releaseZoom ??= allowZoom()
    else {
      releaseZoom?.()
      releaseZoom = null
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => releaseZoom?.())

function step(by: number): void {
  if (index.value === null || count.value < 2) return
  index.value = (index.value + by + count.value) % count.value
}

/*
 * On a touch screen a swipe sideways goes to the next or previous photo and a swipe down closes the
 * viewer (as in K-Notes). The photo follows the finger. Not while the page is pinched
 * larger, where a finger moving pans the photo, nor with two fingers, which pinch.
 */
const SLOP_PX = 10
const STEP_PX = 60
const CLOSE_PX = 100
const offset = ref<{ x: number; y: number } | null>(null)
let swipe: {
  x: number
  y: number
  at: number
  axis: 'x' | 'y' | null
  dx: number
  dy: number
} | null = null

function cancelSwipe(): void {
  swipe = null
  offset.value = null
}

function onTouchStart(event: TouchEvent): void {
  const touch = event.touches[0]
  const zoomed = (window.visualViewport?.scale ?? 1) > 1.01
  if (
    event.touches.length !== 1 ||
    !touch ||
    zoomed ||
    (event.target as Element).closest('button')
  ) {
    cancelSwipe()
    return
  }
  swipe = { x: touch.clientX, y: touch.clientY, at: event.timeStamp, axis: null, dx: 0, dy: 0 }
}

function onTouchMove(event: TouchEvent): void {
  const touch = event.touches[0]
  if (!swipe || !touch || event.touches.length !== 1) {
    cancelSwipe()
    return
  }
  swipe.dx = touch.clientX - swipe.x
  swipe.dy = touch.clientY - swipe.y
  if (!swipe.axis) {
    if (Math.abs(swipe.dx) < SLOP_PX && Math.abs(swipe.dy) < SLOP_PX) return
    const sideways = Math.abs(swipe.dx) > Math.abs(swipe.dy)
    if ((sideways && count.value < 2) || (!sideways && swipe.dy < 0)) {
      swipe = null
      return
    }
    swipe.axis = sideways ? 'x' : 'y'
  }
  if (event.cancelable) event.preventDefault()
  if (reducedMotion()) return
  offset.value = swipe.axis === 'x' ? { x: swipe.dx, y: 0 } : { x: 0, y: Math.max(0, swipe.dy) }
}

function onTouchEnd(event: TouchEvent): void {
  const done = swipe
  swipe = null
  offset.value = null
  if (!done?.axis) return
  const distance = done.axis === 'x' ? Math.abs(done.dx) : done.dy
  const flick = distance > 24 && distance / Math.max(1, event.timeStamp - done.at) > 0.5
  if (done.axis === 'x' && (distance > STEP_PX || flick)) step(done.dx < 0 ? 1 : -1)
  else if (done.axis === 'y' && (distance > CLOSE_PX || flick)) index.value = null
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowRight') step(1)
  else if (event.key === 'ArrowLeft') step(-1)
}

const control =
  'grid size-11 cursor-pointer place-items-center text-ink hover:bg-[color-mix(in_srgb,var(--ink)_12%,transparent)]'
</script>

<template>
  <DialogRoot :open="!!current" @update:open="(open) => !open && (index = null)">
    <DialogPortal>
      <!-- Always dark, whatever the theme: the tokens follow color-scheme. -->
      <DialogOverlay
        class="fixed inset-0 z-40 animate-fade bg-[color-mix(in_srgb,var(--bg)_97%,transparent)] scheme-dark"
        :style="offset ? { opacity: 1 - Math.min(0.6, offset.y / 400) } : undefined"
      />
      <DialogContent
        class="fixed inset-0 z-40 flex flex-col text-ink scheme-dark outline-none"
        :aria-describedby="undefined"
        data-testid="image-viewer"
        @keydown="onKeydown"
        @touchstart="onTouchStart"
        @touchmove="onTouchMove"
        @touchend="onTouchEnd"
        @touchcancel="cancelSwipe"
      >
        <DialogTitle class="sr-only">{{ $t('images.viewer') }}</DialogTitle>
        <div class="flex items-center justify-between px-2 pt-[max(8px,env(safe-area-inset-top))]">
          <span class="ui-meta px-3">
            <template v-if="count > 1">{{ (index ?? 0) + 1 }} / {{ count }}</template>
          </span>
          <button
            type="button"
            :class="control"
            :aria-label="$t('common.close')"
            :title="$t('common.close')"
            @click="index = null"
          >
            <X :size="20" />
          </button>
        </div>
        <div class="relative flex min-h-0 flex-1 items-center justify-center p-4">
          <StoredImage
            v-if="current"
            :key="current.id"
            :hash="current.blob_hash"
            :width="current.width"
            :height="current.height"
            fit="contain"
            class="max-h-full max-w-full bg-transparent!"
            :class="
              !offset &&
              'transition-[translate] duration-150 ease-out motion-reduce:transition-none'
            "
            :style="{
              width: `min(100%, calc((100dvh - 120px) * ${current.width / current.height}))`,
              translate: offset ? `${offset.x}px ${offset.y}px` : undefined,
            }"
          />
          <template v-if="count > 1">
            <button
              type="button"
              :class="[control, 'absolute top-1/2 left-2 -translate-y-1/2']"
              :aria-label="$t('images.previous')"
              :title="$t('images.previous')"
              @click="step(-1)"
            >
              <ChevronLeft :size="24" />
            </button>
            <button
              type="button"
              :class="[control, 'absolute top-1/2 right-2 -translate-y-1/2']"
              :aria-label="$t('images.next')"
              :title="$t('images.next')"
              @click="step(1)"
            >
              <ChevronRight :size="24" />
            </button>
          </template>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
