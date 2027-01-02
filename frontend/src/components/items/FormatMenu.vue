<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Editor } from '@tiptap/core'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import {
  Baseline,
  Bold,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  Pilcrow,
  RemoveFormatting,
  Strikethrough,
  Type,
  Underline,
  X,
} from '@lucide/vue'
import { useSheet } from '@/composables/useSheet'
import { colorVar } from '@/palette'
import HueRadio from '@/components/ui/HueRadio.vue'
import { floatingPanel, iconButton } from '@/components/ui/menu'

/** Text formats for the notes (from K-Notes), with the lists of SPEC 4.5. */
const props = defineProps<{ editor: Editor | undefined }>()
const emit = defineEmits<{ link: [] }>()

// Opened with the mouse, the menu leaves focus (and the selection) in the editor, so typing goes
// on in the new format. Opened from the keyboard it takes focus as usual.
const byPointer = ref(false)
const open = defineModel<boolean>('open', { default: false })
// On a phone the choices take the place of a toolbar rather than a sheet: a sheet would take the
// focus from the text, and the keyboard with it.
const bar = useSheet(open)

// With focus left in the editor, Escape would reach the item detail, which closes. While the
// menu is open, Escape closes only the menu.
function onEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.stopPropagation()
  open.value = false
}
watch(open, (value) => {
  if (value) window.addEventListener('keydown', onEscape, true)
  else window.removeEventListener('keydown', onEscape, true)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onEscape, true))

function choose(run: (editor: Editor) => boolean): void {
  if (props.editor) run(props.editor)
  open.value = false
}

// The palette takes the place of the formats, so the menu never grows over the text.
const coloring = ref<'textColor' | 'highlight' | null>(null)
watch(open, (value) => {
  if (value) coloring.value = null
})
const hue = computed(
  () => (coloring.value && (props.editor?.getAttributes(coloring.value).color as string)) || '',
)
function paint(color: string): void {
  const mark = coloring.value!
  choose((e) =>
    color
      ? e.chain().focus().setMark(mark, { color }).run()
      : e.chain().focus().unsetMark(mark, { extendEmptyMarkRange: true }).run(),
  )
}

const blocks = computed(() => [
  {
    key: 'h1',
    icon: Heading1,
    active: props.editor?.isActive('heading', { level: 1 }),
    run: (e: Editor) => e.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    key: 'h2',
    icon: Heading2,
    active: props.editor?.isActive('heading', { level: 2 }),
    run: (e: Editor) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    key: 'normal',
    icon: Pilcrow,
    active:
      props.editor?.isActive('paragraph') &&
      !props.editor?.isActive('listItem') &&
      !props.editor?.isActive('taskItem'),
    run: (e: Editor) => e.chain().focus().setParagraph().run(),
  },
  {
    key: 'bullets',
    icon: List,
    active: props.editor?.isActive('bulletList'),
    run: (e: Editor) => e.chain().focus().toggleBulletList().run(),
  },
  {
    key: 'numbers',
    icon: ListOrdered,
    active: props.editor?.isActive('orderedList'),
    run: (e: Editor) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    key: 'tasks',
    icon: ListTodo,
    active: props.editor?.isActive('taskList'),
    run: (e: Editor) => e.chain().focus().toggleTaskList().run(),
  },
])
const marks = computed(() => [
  {
    key: 'bold',
    icon: Bold,
    active: props.editor?.isActive('bold'),
    run: (e: Editor) => e.chain().focus().toggleBold().run(),
  },
  {
    key: 'italic',
    icon: Italic,
    active: props.editor?.isActive('italic'),
    run: (e: Editor) => e.chain().focus().toggleItalic().run(),
  },
  {
    key: 'underline',
    icon: Underline,
    active: props.editor?.isActive('underline'),
    run: (e: Editor) => e.chain().focus().toggleUnderline().run(),
  },
  {
    key: 'strike',
    icon: Strikethrough,
    active: props.editor?.isActive('strike'),
    run: (e: Editor) => e.chain().focus().toggleMark('strike').run(),
  },
  {
    key: 'clear',
    icon: RemoveFormatting,
    active: false,
    run: (e: Editor) => e.chain().focus().unsetAllMarks().setParagraph().run(),
  },
])
const colors = computed(() =>
  (
    [
      { name: 'textColor', label: 'format.color', icon: Baseline },
      { name: 'highlight', label: 'format.highlight', icon: Highlighter },
    ] as const
  ).map((mark) => ({
    ...mark,
    color: props.editor?.getAttributes(mark.name).color as string | undefined,
  })),
)
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger
      :class="iconButton"
      :disabled="!editor"
      :aria-label="$t('format.title')"
      :title="$t('format.title')"
      @pointerdown="byPointer = true"
      @mousedown.prevent
      @keydown="byPointer = false"
    >
      <Type :size="18" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :class="bar ? 'ui-sheet ui-sheet--bar' : floatingPanel"
        side="top"
        align="start"
        :side-offset="4"
        data-testid="format-menu"
        @open-auto-focus="(event: Event) => byPointer && event.preventDefault()"
        @close-auto-focus="(event: Event) => byPointer && event.preventDefault()"
      >
        <div
          class="flex items-center gap-0.5 p-1"
          :class="bar && 'min-w-0 flex-1 overflow-x-auto px-2 py-0'"
          role="toolbar"
          :aria-label="$t('format.title')"
        >
          <HueRadio
            v-if="coloring"
            class="p-1.5"
            :label="$t(coloring === 'highlight' ? 'format.highlight' : 'format.color')"
            :model-value="hue"
            @update:model-value="paint"
          />
          <template v-for="(group, index) in coloring ? [] : [blocks, marks]" :key="index">
            <span v-if="index > 0" class="mx-1 h-6 w-px bg-line" aria-hidden="true" />
            <button
              v-for="item in group"
              :key="item.key"
              type="button"
              :class="[
                iconButton,
                item.active && 'bg-[color-mix(in_srgb,var(--ink)_8%,transparent)] text-ink',
              ]"
              :aria-label="$t(`format.${item.key}`)"
              :aria-pressed="item.key === 'clear' ? undefined : !!item.active"
              :title="$t(`format.${item.key}`)"
              @mousedown.prevent
              @click="choose(item.run)"
            >
              <component :is="item.icon" :size="18" />
            </button>
          </template>
          <template v-if="!coloring">
            <span class="mx-1 h-6 w-px bg-line" aria-hidden="true" />
            <button
              v-for="mark in colors"
              :key="mark.name"
              type="button"
              :class="iconButton"
              :aria-label="$t(mark.label)"
              :title="$t(mark.label)"
              :data-testid="`format-${mark.name}`"
              @mousedown.prevent
              @click="coloring = mark.name"
            >
              <component
                :is="mark.icon"
                :size="18"
                :style="mark.color && { color: colorVar(mark.color) }"
              />
            </button>
            <button
              type="button"
              :class="iconButton"
              :aria-label="$t('pages.kinds.link')"
              :title="$t('pages.kinds.link')"
              data-testid="format-link"
              @mousedown.prevent
              @click="((open = false), emit('link'))"
            >
              <Link :size="18" />
            </button>
          </template>
        </div>
        <button
          v-if="bar"
          type="button"
          :class="[iconButton, 'me-2']"
          :aria-label="$t('common.close')"
          :title="$t('common.close')"
          @mousedown.prevent
          @click="open = false"
        >
          <X :size="18" />
        </button>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
