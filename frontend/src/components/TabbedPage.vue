<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowLeft } from '@lucide/vue'
import { useEdgeBack } from '@/composables/useEdgeBack'
import { useTitle } from '@/composables/useTitle'
import { goBack } from '@/router'

/** A page of tabs, one child route each, as the settings and the administration are laid out. */
const props = defineProps<{
  title: string
  /** The page's path; each tab lives at `${base}/${tab.path}`. */
  base: string
  tabs: readonly { path: string; label: string }[]
  /** Prefix of the test ids: `${testid}-tabs` for the strip, `${testid}-${tab.path}` per tab. */
  testid: string
}>()

useTitle(() => props.title)

useEdgeBack(
  () => true,
  () => void goBack('/'),
)

// On a narrow phone the tabs do not all fit: the strip fades out at an edge where more tabs lie
// beyond it, and the open tab is scrolled into sight.
const route = useRoute()
const strip = ref<HTMLElement | null>(null)
const more = ref({ start: false, end: false })
function measure(): void {
  const el = strip.value
  if (!el) return
  const overflow = el.scrollWidth - el.clientWidth
  // Negative in right-to-left layouts.
  const scrolled = Math.abs(el.scrollLeft)
  more.value = { start: overflow > 1 && scrolled > 1, end: overflow > 1 && scrolled < overflow - 1 }
}
const fadeStyle = computed(() => {
  const { start, end } = more.value
  if (!start && !end) return undefined
  const towards = document.documentElement.dir === 'rtl' ? 'to left' : 'to right'
  const image = `linear-gradient(${towards}, ${start ? 'transparent' : 'black'}, black 40px, black calc(100% - 40px), ${end ? 'transparent' : 'black'})`
  return { maskImage: image, webkitMaskImage: image }
})
const observer = new ResizeObserver(measure)
onMounted(() => {
  if (strip.value) observer.observe(strip.value)
})
onBeforeUnmount(() => observer.disconnect())
watch(
  () => route.path,
  async () => {
    await nextTick()
    strip.value
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    measure()
  },
  { immediate: true },
)
</script>

<template>
  <main
    class="mx-auto flex w-full max-w-[760px] flex-col gap-8 px-4 pt-[calc(24px+env(safe-area-inset-top))] pb-6 sm:pt-[calc(40px+env(safe-area-inset-top))] sm:pb-10"
  >
    <header class="flex items-center gap-3">
      <button
        type="button"
        class="ui-icon-button"
        :aria-label="$t('common.back')"
        :title="$t('common.back')"
        data-testid="page-back"
        @click="goBack('/')"
      >
        <ArrowLeft />
      </button>
      <h1 class="text-xl leading-tight">{{ props.title }}</h1>
    </header>
    <div class="flex flex-col gap-8 sm:flex-row sm:gap-10">
      <!-- The hairline is an inset shadow so the active tab's underline can cover it without
           overflowing: any overflow would let the strip be dragged up and down on touch. The
           scrollbar is hidden, as it ran over the hairline; the faded edges show there is more. -->
      <nav
        ref="strip"
        :style="fadeStyle"
        :data-testid="`${testid}-tabs`"
        class="-mx-4 flex shrink-0 scroll-px-4 [scrollbar-width:none] gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain px-4 shadow-[inset_0_-1px_0_var(--line)] sm:mx-0 sm:w-44 sm:flex-col sm:px-0 sm:shadow-none [&::-webkit-scrollbar]:hidden"
        :aria-label="props.title"
        @scroll.passive="measure"
      >
        <RouterLink
          v-for="tab in tabs"
          :key="tab.path"
          :to="`${base}/${tab.path}`"
          replace
          class="ui-press border-b-2 border-transparent px-2 py-2 whitespace-nowrap text-muted hover:text-ink aria-[current=page]:border-ink aria-[current=page]:text-ink sm:border-s-2 sm:border-b-0 sm:px-3"
          :data-testid="`${testid}-${tab.path}`"
        >
          {{ tab.label }}
        </RouterLink>
      </nav>
      <div class="flex min-w-0 flex-1 flex-col gap-10">
        <RouterView />
      </div>
    </div>
  </main>
</template>
