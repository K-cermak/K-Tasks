<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { DatasetData } from '@/composables/useDataset'
import { useMarqueeSelection } from '@/composables/useMarqueeSelection'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useEvaluated, type ViewSettings } from '@/composables/useView'
import type { LocalItem } from '@/db/schema'
import { useSelectionStore } from '@/stores/selection'
import { longPress } from '@/composables/useLongPress'
import ItemCard from './ItemCard.vue'
import { clickSelects, useCovers, subtaskCounts } from './shared'

/**
 * The gallery layout of SPEC 6.5: cards of the chosen size in a masonry grid, as in K-Notes, two
 * columns on phones. Cards are placed by their measured height (estimated until measured), and
 * only those near the screen are in the page (SPEC 14). A rectangle drawn with the mouse selects.
 */
const props = defineProps<{
  data: DatasetData
  view: ViewSettings
  openId?: string | null
  /** The element the gallery scrolls in, as a block on a page; the window otherwise. */
  scroller?: HTMLElement | null
}>()
const emit = defineEmits<{ open: [id: string] }>()

const selection = useSelectionStore()
const phone = useMediaQuery('(max-width: 639px)')
const { evaluated, today } = useEvaluated(props.data, () => props.view)
const items = computed(() => evaluated.value?.items ?? [])
const order = computed(() => items.value.map((i) => i.id))
const counts = computed(() => subtaskCounts(props.data.items.value))
const covers = useCovers(props.data, () => props.view.card.cover)
const dueId = computed(() => props.data.dataset.value?.due_property_id ?? null)
const visible = computed(() => {
  const byId = new Map(props.data.properties.value.map((p) => [p.id, p]))
  return props.view.props.flatMap((p) => {
    const property = byId.get(p.id)
    return property ? [property] : []
  })
})

const container = ref<HTMLElement | null>(null)
const width = ref(0)
const heights = reactive(new Map<string, number>())
const SIZES = { small: 180, medium: 240, large: 320 }
const ESTIMATE = { small: 72, medium: 88, large: 110 }

const layout = computed(() => {
  const gap = phone.value ? 8 : 16
  const wanted = SIZES[props.view.card.size]
  const columns = phone.value ? 2 : Math.max(1, Math.floor((width.value + gap) / (wanted + gap)))
  const cardWidth = phone.value ? (width.value - gap) / 2 : Math.min(wanted, width.value)
  const bottoms = Array.from({ length: columns }, () => 0)
  const placed = items.value.map((item) => {
    const column = bottoms.indexOf(Math.min(...bottoms))
    const height = heights.get(item.id) ?? ESTIMATE[props.view.card.size]
    const at = { item, x: column * (cardWidth + gap), y: bottoms[column]!, height }
    bottoms[column]! += height + gap
    return at
  })
  return { cardWidth, placed, height: Math.max(0, Math.max(...bottoms) - gap) }
})

// The part of the gallery on screen, with a margin, in the gallery's own coordinates.
const window_ = ref({ top: 0, bottom: 2000 })
function measureWindow(): void {
  const frame = props.scroller?.getBoundingClientRect()
  const top = (container.value?.getBoundingClientRect().top ?? 0) - (frame?.top ?? 0)
  const height = frame?.height ?? window.innerHeight
  window_.value = { top: -top - 800, bottom: -top + height + 800 }
}
const shown = computed(() =>
  layout.value.placed.filter(
    (p) => p.y + p.height >= window_.value.top && p.y <= window_.value.bottom,
  ),
)

const resize = new ResizeObserver(([entry]) => {
  if (entry) width.value = entry.contentRect.width
  measureWindow()
})
const cards = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const id = (entry.target as HTMLElement).dataset.item
    if (id) heights.set(id, entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height)
  }
})
const observed = new Map<string, Element>()
function track(id: string, element: unknown): void {
  const previous = observed.get(id)
  if (previous === element) return
  if (previous) cards.unobserve(previous)
  const el = (element as { $el?: Element } | null)?.$el
  if (el instanceof Element) {
    observed.set(id, el)
    cards.observe(el)
  } else observed.delete(id)
}

// The block hands over its element only after the gallery is mounted.
watch(
  () => props.scroller ?? window,
  (target, _, onCleanup) => {
    target.addEventListener('scroll', measureWindow, { passive: true })
    onCleanup(() => target.removeEventListener('scroll', measureWindow))
    measureWindow()
  },
  { immediate: true, flush: 'post' },
)
onMounted(() => {
  if (container.value) resize.observe(container.value)
})
onBeforeUnmount(() => {
  resize.disconnect()
  cards.disconnect()
})

const marquee = useMarqueeSelection(container, () => true)

function onClick(event: MouseEvent, item: LocalItem): void {
  if (clickSelects(event, item.id, order.value, selection)) return
  emit('open', item.id)
}
</script>

<template>
  <div
    ref="container"
    class="relative"
    :style="{ height: `${layout.height}px` }"
    data-testid="gallery-layout"
  >
    <ItemCard
      v-for="place in shown"
      :key="place.item.id"
      :ref="(card) => track(place.item.id, card)"
      class="absolute"
      :style="{
        width: `${layout.cardWidth}px`,
        insetInlineStart: `${place.x}px`,
        top: `${place.y}px`,
      }"
      :item="place.item"
      :visible="visible"
      :options="data.optionById.value"
      :due-id="dueId"
      :subtasks="counts.get(place.item.id)"
      :cover="covers.get(place.item.id)"
      :size="view.card.size"
      :selected="selection.has(place.item.id)"
      :current="openId === place.item.id"
      :today="today"
      v-bind="longPress(() => selection.toggle(place.item.id))"
      @click="(e: MouseEvent) => onClick(e, place.item)"
    />
    <div
      v-if="marquee.box.value"
      class="pointer-events-none fixed z-30 border border-accent bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]"
      :style="{
        left: `${marquee.box.value.left}px`,
        top: `${marquee.box.value.top}px`,
        width: `${marquee.box.value.width}px`,
        height: `${marquee.box.value.height}px`,
      }"
    />
  </div>
</template>
