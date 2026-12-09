<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { GripVertical, ListChecks, PanelRightOpen, Star } from '@lucide/vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { update } from '@/db/repo'
import type { LocalItem, LocalOption, LocalProperty } from '@/db/schema'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import ValueView from '@/components/items/ValueView.vue'

/**
 * One item in the list layout (SPEC 6.2): the done checkbox, the title, a second line with the
 * visible properties and the star. With a mouse the title is edited in place, with the keys of 6.2;
 * on touch a tap opens the item.
 */
const props = defineProps<{
  item: LocalItem
  sub?: boolean
  /** The dataset has a done role, so the row has a checkbox. */
  checkable: boolean
  visible: LocalProperty[]
  options: Map<string, LocalOption>
  dueId: string | null
  subtasks?: { done: number; all: number }
  draggable: boolean
  current: boolean
  today: string
}>()
const emit = defineEmits<{
  open: []
  done: [value: boolean]
  enter: [caretAtStart: boolean]
  indent: []
  outdent: []
  removeEmpty: []
  move: [direction: -1 | 1]
}>()

const fine = useMediaQuery('(pointer: fine)')
const field = ref<HTMLInputElement | null>(null)
const draft = ref(props.item.title)
let focused = false
function setFocus(value: boolean): void {
  focused = value
  if (!value) flush()
}

const { schedule, flush, pending } = useDebouncedSave(async () => {
  if (draft.value !== props.item.title) await update('item', props.item.id, { title: draft.value })
})
watch(
  () => props.item.title,
  (title) => {
    if (!focused && !pending()) draft.value = title
  },
)

const meta = computed(() =>
  props.visible.filter((p) => {
    const value = props.item.values[p.id]
    return (
      ['created', 'edited', 'completed'].includes(p.type) ||
      (value !== undefined && value !== null && value !== '' && value !== false)
    )
  }),
)
const done = computed(() => props.item.done === 1)

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return
  const input = event.target as HTMLInputElement
  switch (event.key) {
    case 'Enter':
      event.preventDefault()
      flush()
      emit('enter', input.selectionStart === 0 && draft.value.length > 0)
      break
    case 'Tab':
      event.preventDefault()
      flush()
      if (event.shiftKey) emit('outdent')
      else emit('indent')
      break
    case 'Backspace':
      if (draft.value === '') {
        event.preventDefault()
        emit('removeEmpty')
      }
      break
    case 'ArrowUp':
    case 'ArrowDown':
      event.preventDefault()
      flush()
      emit('move', event.key === 'ArrowUp' ? -1 : 1)
      break
    case 'Escape':
      input.blur()
      break
  }
}

defineExpose({
  /** Puts the cursor in the title; `typed` is text meant for it that was typed before it existed. */
  async focus(caret: 'start' | 'end' = 'end', typed = '') {
    await nextTick()
    const input = field.value
    if (!input) return
    if (typed) {
      draft.value = typed
      schedule()
      await nextTick()
    }
    input.focus()
    const at = caret === 'start' ? 0 : input.value.length
    input.setSelectionRange(at, at)
  },
})
</script>

<template>
  <div
    class="group relative flex min-h-11 items-center gap-3 border-b border-line bg-bg py-1.5 ps-2 pe-1 pointer-coarse:min-h-13"
    :class="[sub && 'ps-[38px]', current && 'bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))]']"
    :data-testid="`row-${item.id}`"
    :data-item="item.id"
    :data-title="item.title"
  >
    <span
      v-if="draggable && fine"
      class="drag-handle absolute -start-6 grid h-8 w-5 cursor-grab place-items-center text-faint opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      aria-hidden="true"
    >
      <GripVertical :size="16" />
    </span>
    <UiCheckbox
      v-if="checkable"
      class="ui-hit shrink-0"
      :model-value="done"
      :aria-label="$t('items.done')"
      data-testid="row-done"
      @update:model-value="(value) => emit('done', value === true)"
    />
    <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
      <input
        v-if="fine"
        ref="field"
        v-model="draft"
        class="min-w-[8ch] flex-[1_1_12ch] bg-transparent outline-none placeholder:text-faint"
        :class="done && checkable && 'text-muted line-through'"
        :placeholder="$t('items.untitled')"
        :aria-label="$t('items.title')"
        maxlength="1000"
        data-testid="row-title"
        @input="schedule"
        @focus="setFocus(true)"
        @blur="setFocus(false)"
        @keydown="onKeydown"
      />
      <button
        v-else
        type="button"
        class="min-w-0 flex-1 cursor-pointer text-start"
        :class="[done && checkable && 'text-muted line-through', !item.title && 'text-faint']"
        data-testid="row-title"
        @click="emit('open')"
      >
        {{ item.title || $t('items.untitled') }}
      </button>
      <span
        v-if="meta.length || subtasks"
        class="inline-flex cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-1"
        @click="emit('open')"
      >
        <span
          v-if="subtasks"
          class="inline-flex items-center gap-1 text-meta text-muted tabular-nums"
          :aria-label="$t('items.subtaskCount', { done: subtasks.done, all: subtasks.all })"
        >
          <ListChecks :size="13" />{{ subtasks.done }}/{{ subtasks.all }}
        </span>
        <ValueView
          v-for="property in meta"
          :key="property.id"
          :property="property"
          :item="item"
          :options="options"
          :due="property.id === dueId && !done"
          named
          :today="today"
        />
      </span>
    </div>
    <button
      v-if="fine"
      type="button"
      class="ui-icon-button size-8 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
      :aria-label="$t('items.open')"
      :title="$t('items.open')"
      data-testid="row-open"
      @click="emit('open')"
    >
      <PanelRightOpen :size="16" />
    </button>
    <button
      type="button"
      class="ui-hit grid size-8 shrink-0 cursor-pointer place-items-center"
      :class="item.starred ? 'text-ink' : 'text-faint'"
      :aria-label="$t('items.star')"
      :aria-pressed="item.starred"
      data-testid="row-star"
      @click="update('item', item.id, { starred: !item.starred })"
    >
      <Star :size="16" :class="item.starred && 'fill-current'" />
    </button>
  </div>
</template>
