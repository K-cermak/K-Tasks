<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { update } from '@/db/repo'
import { emptyDoc, type RichNode } from '@/db/richtext'
import type { LocalBlock } from '@/db/schema'
import { colorVar } from '@/palette'
import NotesEditor from '@/components/items/NotesEditor.vue'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'
import IconColorPicker from '@/components/datasets/IconColorPicker.vue'

/**
 * A heading, or text in the format of the notes, edited in place while the page is edited. While
 * it is viewed they are read-only, except a text set to stay editable (SPEC 7.4).
 */
const props = defineProps<{ block: LocalBlock; editing: boolean }>()
const { t } = useI18n()
const heading = computed(() => props.block.kind === 'heading')
const draft = ref(props.block.text)
const typing = ref(false)

const save = useDebouncedSave(async () => {
  if (draft.value !== props.block.text) await update('block', props.block.id, { text: draft.value })
})
watch(
  () => props.block.text,
  (text) => {
    if (!typing.value && !save.pending()) draft.value = text
  },
)
// Leaving editing mode unmounts the field without a blur.
watch(
  () => props.editing,
  (value) => {
    if (!value) done()
  },
)
function done(): void {
  typing.value = false
  save.flush()
}
const icon = computed({
  get: () => props.block.icon ?? '',
  set: (value) => void update('block', props.block.id, { icon: value }),
})
const color = computed({
  get: () => props.block.color ?? 'graphite',
  set: (value) => void update('block', props.block.id, { color: value }),
})

const readonly = computed(() => !props.editing && !props.block.always_edit)
const tint = computed(() =>
  props.block.background
    ? {
        background: `color-mix(in srgb, ${colorVar(props.block.background)} 14%, var(--bg))`,
        // On the tint the accent alone would be too faint to read.
        '--link': 'color-mix(in srgb, var(--accent) 60%, var(--ink))',
      }
    : undefined,
)
</script>

<template>
  <div v-if="heading && editing" class="flex w-full min-w-0 items-center gap-1.5">
    <IconColorPicker v-model:icon="icon" v-model:color="color" optional small />
    <input
      v-model="draft"
      class="w-full min-w-0 bg-transparent text-[calc(var(--type)*1.0625)] leading-[1.35] font-semibold tracking-[-0.01em] outline-none placeholder:text-faint"
      maxlength="200"
      :placeholder="$t('pages.headingPlaceholder')"
      :aria-label="$t('pages.kinds.heading')"
      data-testid="heading-block"
      @input="save.schedule"
      @focus="typing = true"
      @blur="done"
      @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
    />
  </div>
  <h2
    v-else-if="heading"
    class="flex min-h-6 w-full min-w-0 items-center gap-2 text-[calc(var(--type)*1.0625)] leading-[1.35] font-semibold tracking-[-0.01em] break-words"
    data-testid="heading-block"
  >
    <DatasetIcon v-if="block.icon" :icon="block.icon" :color="block.color" :size="20" />
    <span class="min-w-0">{{ block.text }}</span>
  </h2>
  <NotesEditor
    v-else
    :id="block.id"
    entity="block"
    class="w-full min-w-0"
    :class="block.background && ['px-3 pt-3', readonly && 'pb-3']"
    :style="tint"
    :body="(block.body ?? emptyDoc()) as unknown as RichNode"
    :readonly="readonly"
    tickable
    :label="t('pages.kinds.text')"
    :placeholder="t('pages.textPlaceholder')"
    testid="text-block"
    format-when-active
  />
</template>
