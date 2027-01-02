<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { useSheet } from '@/composables/useSheet'
import { update } from '@/db/repo'
import type { LocalItem, LocalOption, LocalProperty } from '@/db/schema'
import { numberText, parseNumber, validEmail, validPhone, validUrl } from '@/db/values'
import { floatingPanel } from '@/components/ui/menu'
import SheetBackdrop from '@/components/ui/SheetBackdrop.vue'
import SheetHandle from '@/components/ui/SheetHandle.vue'
import ValueEditor from '@/components/items/ValueEditor.vue'
import ValueView from '@/components/items/ValueView.vue'
import { placeCaret } from './shared'

/**
 * One cell of the table layout (SPEC 6.3). Text and numbers are typed in place; checkboxes,
 * ratings and options are edited where they are; a date opens a small editor, a sheet on phones.
 */
const props = defineProps<{
  property: LocalProperty
  item: LocalItem
  options: LocalOption[]
  optionById: Map<string, LocalOption>
  due: boolean
  today: string
  /** Typing in place: the text it starts with, or null when not editing. */
  editing: string | null
  /** Where the cursor starts in that text; null puts it at the end. */
  caret?: number | null
}>()
const emit = defineEmits<{ done: [move: 'down' | 'right' | 'none'] }>()

export type CellKind = 'inline' | 'direct' | 'popover' | 'readonly'
const INLINE = ['text', 'number', 'url', 'email', 'phone']

const kind = computed<CellKind>(() => {
  const type = props.property.type
  if (INLINE.includes(type)) return 'inline'
  if (['checkbox', 'rating', 'select', 'status', 'multi'].includes(type)) return 'direct'
  if (type === 'date') return 'popover'
  return 'readonly'
})

const input = ref<HTMLInputElement | null>(null)
const text = ref('')
watch(
  () => props.editing,
  async (value) => {
    if (value === null) return
    text.value = value
    await nextTick()
    if (input.value) placeCaret(input.value, props.caret ?? null)
  },
  { immediate: true },
)

function stored(): string {
  const v = props.item.values[props.property.id]
  if (typeof v === 'number') return numberText(v)
  return typeof v === 'string' ? v : ''
}

/** The typed text as a value of the property, null to clear, or undefined when it is not valid. */
function parsed(raw: string): unknown {
  const t = props.property.type === 'text' ? raw : raw.trim()
  if (!t.trim()) return null
  switch (props.property.type) {
    case 'number':
      return parseNumber(t) ?? undefined
    case 'url':
      return validUrl(t) ? t : undefined
    case 'email':
      return validEmail(t) ? t : undefined
    case 'phone':
      return validPhone(t) ? t : undefined
    default:
      return t.slice(0, 10_000)
  }
}

// Enter and Tab end editing, and the blur that follows must not save a second time.
let closing = false
watch(
  () => props.editing,
  (value) => {
    if (value !== null) closing = false
  },
)

async function commit(move: 'down' | 'right' | 'none'): Promise<void> {
  if (closing) return
  closing = true
  const value = parsed(text.value)
  if (value !== undefined && text.value !== stored()) {
    await update('item', props.item.id, { [`value:${props.property.id}`]: value })
  }
  emit('done', move)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return
  event.stopPropagation()
  if (event.key === 'Enter') {
    event.preventDefault()
    void commit('down')
  } else if (event.key === 'Tab') {
    event.preventDefault()
    void commit('right')
  } else if (event.key === 'Escape') {
    event.preventDefault()
    closing = true
    emit('done', 'none')
  }
}

const open = ref(false)
const sheet = useSheet(open)
const root = ref<HTMLElement | null>(null)

defineExpose({
  kind,
  /** Opens the editor of a cell that has one: the option list, the date, a checkbox toggles. */
  activate(): void {
    if (kind.value === 'popover') open.value = true
    else if (props.property.type === 'checkbox') {
      void update('item', props.item.id, {
        [`value:${props.property.id}`]: props.item.values[props.property.id] === true ? null : true,
      })
    } else root.value?.querySelector<HTMLButtonElement>('button')?.click()
  },
})
</script>

<template>
  <div ref="root" class="flex h-full min-w-0 items-center px-2.5">
    <input
      v-if="editing !== null"
      ref="input"
      v-model="text"
      class="h-full w-full min-w-0 bg-transparent outline-none"
      :class="property.type === 'number' && 'text-end tabular-nums'"
      :aria-label="property.name"
      :aria-invalid="parsed(text) === undefined || undefined"
      @keydown="onKeydown"
      @blur="commit('none')"
    />
    <ValueEditor
      v-else-if="kind === 'direct'"
      :property="property"
      :item="item"
      :options="options"
      bare
    />
    <PopoverRoot v-else-if="kind === 'popover'" v-model:open="open">
      <PopoverTrigger
        class="flex h-full w-full min-w-0 cursor-pointer items-center text-start"
        :aria-label="property.name"
      >
        <ValueView
          :property="property"
          :item="item"
          :options="optionById"
          :due="due"
          :today="today"
        />
      </PopoverTrigger>
      <PopoverPortal>
        <SheetBackdrop v-if="sheet" class="z-50" :open="open" @close="open = false" />
        <PopoverContent
          :class="sheet ? 'ui-sheet' : [floatingPanel, 'p-3']"
          align="start"
          :side-offset="2"
          @close-auto-focus.prevent="emit('done', 'none')"
        >
          <SheetHandle v-if="sheet" @close="open = false" />
          <div :class="sheet && 'px-4 pb-4'">
            <ValueEditor :property="property" :item="item" :options="options" />
          </div>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
    <div
      v-else
      class="flex min-w-0 flex-1 items-center overflow-hidden whitespace-nowrap"
      :class="property.type === 'number' && 'justify-end'"
    >
      <ValueView
        :property="property"
        :item="item"
        :options="optionById"
        :due="due"
        :today="today"
        cell
      />
    </div>
  </div>
</template>
