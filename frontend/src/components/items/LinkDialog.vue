<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Editor } from '@tiptap/core'
import { Selection, type Transaction } from '@tiptap/pm/state'
import { validUrl } from '@/db/values'
import { linkAtCaret } from '@/editor/extensions'
import UiButton from '@/components/ui/UiButton.vue'
import UiSheet from '@/components/ui/UiSheet.vue'

/** The text and the address of a link at the caret, or made from the selected text (SPEC 4.5). */
const props = defineProps<{ editor: Editor }>()
const open = defineModel<boolean>('open', { required: true })

const text = ref('')
const address = ref('')
const existing = ref(false)
/** Selected text in several blocks keeps its words; only its address is asked for. */
const fixedText = ref(false)
/** What the link replaces. The editor's own selection moves as the focus leaves it. */
let range = { from: 0, to: 0 }

watch(open, (value) => {
  if (!value) return
  const { editor } = props
  const current = linkAtCaret(editor)
  const href = current?.own ? current.href : undefined
  existing.value = !!href
  const { selection, doc } = editor.state
  range = current?.own ?? { from: selection.from, to: selection.to }
  fixedText.value = !doc.resolve(range.from).sameParent(doc.resolve(range.to))
  text.value = doc.textBetween(range.from, range.to, ' ')
  address.value = href ?? (validUrl(text.value.trim()) ? text.value.trim() : '')
})

// "example.com" is how people write an address.
const href = computed(() => {
  const value = address.value.trim()
  return !value || /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`
})
const valid = computed(() => validUrl(href.value))

function save(): void {
  if (!valid.value) return
  const words = text.value.trim() || href.value
  const link = props.editor.schema.marks.link!.create({ href: href.value })
  apply((tr, { from, to }) => {
    if (fixedText.value || words === tr.doc.textBetween(from, to, ' ')) {
      tr.addMark(from, to, link)
    } else {
      // Other formats of the text it replaces stay.
      const marks = tr.doc.resolve(from === to ? from : from + 1).marks()
      tr.replaceWith(from, to, props.editor.schema.text(words, link.addToSet(marks)))
    }
  })
}
function unlink(): void {
  apply((tr, { from, to }) => tr.removeMark(from, to, props.editor.schema.marks.link))
}
/** One change of the document, with the caret after it. */
function apply(change: (tr: Transaction, at: typeof range) => unknown): void {
  const { state, view } = props.editor
  // The text may have got shorter meanwhile, by an edit from another device.
  const size = state.doc.content.size
  const at = { from: Math.min(range.from, size), to: Math.min(range.to, size) }
  const tr = state.tr
  change(tr, at)
  tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(at.to)), -1))
  view.dispatch(tr)
  open.value = false
}
function onClosed(event: Event): void {
  event.preventDefault()
  props.editor.commands.focus()
}
</script>

<template>
  <UiSheet v-model:open="open" :title="$t('pages.kinds.link')" @close-auto-focus="onClosed">
    <!-- Portalled, but still a child of the item or the page as far as Vue's events go. -->
    <form
      class="flex flex-col gap-4"
      data-testid="link-dialog"
      @submit.prevent.stop="save"
      @keydown.stop
    >
      <label class="ui-field">
        <span class="ui-label">{{ $t('pages.address') }}</span>
        <input
          v-model="address"
          class="ui-input"
          type="text"
          inputmode="url"
          autocapitalize="off"
          spellcheck="false"
          maxlength="2048"
          placeholder="https://"
          autofocus
          data-testid="link-address"
        />
      </label>
      <label v-if="!fixedText" class="ui-field">
        <span class="ui-label">{{ $t('format.normal') }}</span>
        <input v-model="text" class="ui-input" maxlength="1000" data-testid="link-text" />
      </label>
      <div class="ui-dialog__actions">
        <UiButton
          v-if="existing"
          variant="danger"
          class="me-auto"
          data-testid="link-remove"
          @click="unlink"
          >{{ $t('format.removeLink') }}</UiButton
        >
        <UiButton @click="open = false">{{ $t('common.cancel') }}</UiButton>
        <UiButton type="submit" variant="primary" :disabled="!valid" data-testid="link-save">{{
          $t('common.save')
        }}</UiButton>
      </div>
    </form>
  </UiSheet>
</template>
