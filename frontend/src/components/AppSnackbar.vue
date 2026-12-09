<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import { useSnackbarStore } from '@/stores/snackbar'

const snackbar = useSnackbarStore()

// On phones the snackbar spans the bottom of the screen, where the floating buttons sit; it tells
// them through --snackbar-offset how far to move up while it shows, so it never covers them.
const GAP_PX = 8
const box = ref<HTMLElement | null>(null)
let height = 0

function publish(): void {
  const offset = snackbar.current && height > 0 ? height + GAP_PX : 0
  document.documentElement.style.setProperty('--snackbar-offset', `${offset}px`)
}

const observer = new ResizeObserver(([entry]) => {
  height = entry?.borderBoxSize[0]?.blockSize ?? entry?.contentRect.height ?? 0
  publish()
})
watch(() => snackbar.current, publish)
onMounted(() => {
  if (box.value) observer.observe(box.value)
  publish()
})
onBeforeUnmount(() => {
  observer.disconnect()
  document.documentElement.style.removeProperty('--snackbar-offset')
})
</script>

<template>
  <div
    ref="box"
    class="pointer-events-none fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-50 grid items-end justify-items-start sm:right-auto sm:left-6"
    aria-live="polite"
  >
    <!-- Transitions rather than keyframes: a new message can replace one that is still arriving.
         It leaves the way it came, a little faster. While one leaves and the next arrives, both
         share the one grid cell, so the new one does not start beside the old and then jump. -->
    <Transition
      enter-from-class="opacity-0 translate-y-2 motion-reduce:translate-y-0"
      leave-to-class="opacity-0 translate-y-2 motion-reduce:translate-y-0"
      enter-active-class="transition-[opacity,translate] duration-240 ease-out"
      leave-active-class="transition-[opacity,translate] duration-150 ease-out"
    >
      <div
        v-if="snackbar.current"
        :key="snackbar.current.id"
        role="status"
        class="ui-snackbar pointer-events-auto col-start-1 row-start-1 w-full max-w-[480px] sm:w-auto sm:min-w-[320px]"
        data-testid="snackbar"
      >
        <span class="flex-1">{{ snackbar.current.text }}</span>
        <button
          v-if="snackbar.current.action"
          type="button"
          class="ui-snackbar__action"
          @click="snackbar.act()"
        >
          {{ snackbar.current.action.label }}
        </button>
        <button
          type="button"
          class="ui-icon-button"
          :aria-label="$t('common.close')"
          @click="snackbar.close()"
        >
          <X :size="16" />
        </button>
      </div>
    </Transition>
  </div>
</template>
