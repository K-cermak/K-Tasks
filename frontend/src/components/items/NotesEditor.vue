<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { JSONContent } from '@tiptap/core'
import { Editor, EditorContent } from '@tiptap/vue-3'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { limitLists, type RichNode } from '@/db/richtext'
import { update } from '@/db/repo'
import { noteExtensions } from '@/editor/extensions'
import FormatMenu from './FormatMenu.vue'

/**
 * Rich text in Tiptap (SPEC 4.5): an item's notes or a text block's body, saved as typed; edits
 * from elsewhere show unless typing.
 */
const props = withDefaults(
  defineProps<{
    entity?: 'item' | 'block'
    id: string
    body: RichNode
    readonly?: boolean
    label?: string
    placeholder?: string
    testid?: string
    /** Offers the format menu only while the text has focus, for pages with many text blocks. */
    formatWhenActive?: boolean
  }>(),
  { entity: 'item', label: undefined, placeholder: undefined, testid: 'item-notes' },
)

const { t } = useI18n()
let focused = false
const within = ref(false)
const formatOpen = ref(false)
function leave(event: FocusEvent): void {
  if (!(event.currentTarget as Element).contains(event.relatedTarget as Node | null)) {
    within.value = false
  }
}
let lastSaved = JSON.stringify(props.body)

// The editor needs one paragraph to put the cursor in.
function content(doc: RichNode): JSONContent {
  return doc.content?.length ? doc : { type: 'doc', content: [{ type: 'paragraph' }] }
}

const editor = shallowRef(
  new Editor({
    extensions: noteExtensions(props.placeholder ?? t('items.notesPlaceholder')),
    content: content(props.body),
    editable: !props.readonly,
    // Tiptap would add a <style> element, which the Content Security Policy blocks; main.css has the rules.
    injectCSS: false,
    onUpdate: () => schedule(),
    onFocus: () => (focused = true),
    onBlur: () => {
      focused = false
      flush()
    },
    editorProps: {
      attributes: { 'aria-label': props.label ?? t('items.notes'), 'data-testid': props.testid },
    },
  }),
)

const { schedule, flush, pending } = useDebouncedSave(async () => {
  const body = limitLists(editor.value.getJSON() as RichNode)
  // A document of one empty paragraph is no notes at all.
  const empty = editor.value.isEmpty
  const value = empty ? { type: 'doc', content: [] } : body
  const text = JSON.stringify(value)
  if (text === lastSaved) return
  lastSaved = text
  await update(props.entity, props.id, { body: value })
})

watch(
  () => props.body,
  (body) => {
    const text = JSON.stringify(body)
    if (pending() || focused || text === lastSaved) return
    lastSaved = text
    editor.value.commands.setContent(content(body), { emitUpdate: false })
  },
)
watch(
  () => props.readonly,
  (value) => editor.value.setEditable(!value, false),
)
onBeforeUnmount(() => {
  flush()
  editor.value.destroy()
})
</script>

<template>
  <div class="flex flex-col gap-1" @focusin="within = true" @focusout="leave">
    <EditorContent :editor="editor" class="notes-editor min-h-12" />
    <!-- Invisible rather than gone, so the block keeps its height as the focus comes and goes.
         The menu renders no element of its own to take the classes. -->
    <div
      v-if="!readonly"
      class="flex self-start"
      :class="formatWhenActive && !within && !formatOpen && 'invisible'"
    >
      <FormatMenu v-model:open="formatOpen" :editor="editor" />
    </div>
  </div>
</template>
