<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { update } from '@/db/repo'
import type { LocalBlock } from '@/db/schema'

/**
 * A heading or a paragraph of plain text, edited in place (SPEC 7.4). Text shows line breaks and
 * clickable addresses while it is not being edited.
 */
const props = defineProps<{ block: LocalBlock }>()
const heading = computed(() => props.block.kind === 'heading')
const draft = ref(props.block.text)
const editing = ref(false)
const field = ref<HTMLTextAreaElement | HTMLInputElement | null>(null)

const save = useDebouncedSave(async () => {
  if (draft.value !== props.block.text) await update('block', props.block.id, { text: draft.value })
})
watch(
  () => props.block.text,
  (text) => {
    if (!editing.value && !save.pending()) draft.value = text
  },
)

async function edit(event: MouseEvent): Promise<void> {
  if ((event.target as HTMLElement).closest('a')) return
  editing.value = true
  await nextTick()
  field.value?.focus()
}
function done(): void {
  editing.value = false
  save.flush()
}

const URL_PATTERN = /\b(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g
/** The text in plain runs and addresses, which render as links. */
const parts = computed(() => {
  const result: { text: string; url?: boolean }[] = []
  let last = 0
  for (const match of props.block.text.matchAll(URL_PATTERN)) {
    if (match.index > last) result.push({ text: props.block.text.slice(last, match.index) })
    result.push({ text: match[0], url: true })
    last = match.index + match[0].length
  }
  if (last < props.block.text.length) result.push({ text: props.block.text.slice(last) })
  return result
})
</script>

<template>
  <input
    v-if="heading"
    v-model="draft"
    class="w-full min-w-0 bg-transparent text-[calc(var(--type)*1.0625)] leading-[1.35] font-semibold tracking-[-0.01em] outline-none placeholder:text-faint"
    maxlength="200"
    :placeholder="$t('pages.headingPlaceholder')"
    :aria-label="$t('pages.kinds.heading')"
    data-testid="heading-block"
    @input="save.schedule"
    @focus="editing = true"
    @blur="done"
    @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
  />
  <textarea
    v-else-if="editing"
    ref="field"
    v-model="draft"
    class="field-sizing-content w-full resize-none bg-transparent leading-[1.6] whitespace-pre-wrap outline-none"
    maxlength="5000"
    :aria-label="$t('pages.kinds.text')"
    @input="save.schedule"
    @blur="done"
  />
  <div
    v-else
    class="min-h-6 w-full cursor-text leading-[1.6] break-words whitespace-pre-wrap"
    :class="!block.text && 'text-faint'"
    role="textbox"
    tabindex="0"
    :aria-label="$t('pages.kinds.text')"
    data-testid="text-block"
    @click="edit"
    @keydown.enter.prevent="edit($event as unknown as MouseEvent)"
  >
    <template v-if="!block.text">{{ $t('pages.textPlaceholder') }}</template>
    <template v-for="(part, index) in parts" :key="index">
      <a
        v-if="part.url"
        :href="part.text"
        target="_blank"
        rel="noopener noreferrer"
        class="text-accent underline underline-offset-2"
        >{{ part.text }}</a><template v-else>{{ part.text }}</template>
    </template>
  </div>
</template>
