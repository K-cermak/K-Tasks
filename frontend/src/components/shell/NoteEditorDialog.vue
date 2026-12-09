<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import NoteForm from '@/components/notes/NoteForm.vue'
import { useCardMorph } from '@/composables/useCardMorph'
import { useEdgeBack } from '@/composables/useEdgeBack'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { noteBackground, noteSurface, type NoteColor } from '@/notes'
import { restoreHeldFocus } from '@/keyboard'
import { goBack } from '@/router'
import { setBarColor } from '@/theme'

// The open note has its own route, so Back and the Android back gesture close it (SPEC 9, Editor).
// On phones it fills the visual viewport, so the on-screen keyboard does not cover its toolbar.
const props = defineProps<{ open: boolean; fallback: string }>()

const route = useRoute()
const form = ref<{ finish: () => Promise<void>; color: NoteColor; loaded: boolean } | null>(null)
const content = ref<{ $el: unknown } | null>(null)
const morph = useCardMorph()
let closing = false

interface Shown {
  id: string
  type: 'text' | 'checklist'
  label?: string
}

// The note being shown outlives its route while the editor animates closed, so the form keeps
// showing it instead of switching to an empty one.
const shown = ref<Shown | null>(null)
watch(
  () => (props.open ? route.fullPath : null),
  (path, previous) => {
    if (path === null) return
    closing = false
    const id = String(route.params.id)
    shown.value = {
      id,
      type: route.query.type === 'checklist' ? 'checklist' : 'text',
      label: route.query.label ? String(route.query.label) : undefined,
    }
    // A note opened from inside the editor (a conflict copy's original) has no card to grow from.
    if (previous) return
    morph.prepare(id)
    // A note that takes long to load opens without waiting for it.
    setTimeout(() => morph.grow(box(), id), 300)
  },
  { immediate: true },
)

function box(): HTMLElement | null {
  const el = content.value?.$el
  return el instanceof HTMLElement ? el : null
}

watch(
  () => morph.phase.value === 'waiting' && form.value?.loaded === true,
  (ready) => {
    const id = shown.value?.id
    // A frame later the editor has laid out the note's text, so the box grows to its real height.
    if (ready && id) requestAnimationFrame(() => morph.grow(box(), id))
  },
)

// Before the dialog renders as closed, while the editor still stands where it was.
watch(
  () => props.open,
  (open) => {
    if (!open && shown.value) morph.shrink(box(), shown.value.id)
  },
)

// The phone editor fills the screen up to the status bar, which would otherwise keep the page's
// colour above a coloured note.
const phone = useMediaQuery('(max-width: 639px)')

// An existing note opens with the cursor in its text only where there is a mouse: on a touch
// screen the keyboard would rise over the note every time it is opened just to be read.
const finePointer = useMediaQuery('(pointer: fine)')
const autofocus = computed(() => shown.value?.id === 'new' || finePointer.value)

// A tap on the backdrop of a sheet opened from the note closes the sheet, not the note.
function keepOpenForSheet(event: Event): void {
  if ((event.target as Element | null)?.closest('.ui-sheet-backdrop')) event.preventDefault()
}

/** Reka would put focus on the first field, the title, before the form places the cursor. */
function openAutoFocus(event: Event): void {
  if (autofocus.value) event.preventDefault()
}

function closeAutoFocus(event: Event): void {
  if (restoreHeldFocus()) event.preventDefault()
}

watch(
  () => (props.open && phone.value ? form.value?.color : undefined),
  (color) => setBarColor(color && color !== 'default' ? `var(--note-${color})` : null),
)
onBeforeUnmount(() => setBarColor(null))

useEdgeBack(
  () => props.open && phone.value,
  () => void close(),
)

async function close(): Promise<void> {
  if (closing) return
  closing = true
  await form.value?.finish()
  // Back keeps the list's scroll position; a directly opened note goes to the list instead.
  await goBack(props.fallback)
}
</script>

<template>
  <DialogRoot :open="open" @update:open="(value) => !value && close()">
    <DialogPortal>
      <DialogOverlay
        class="fixed inset-0 z-30 animate-fade bg-scrim data-[state=closed]:animate-fade-out"
        :class="{ 'note-scrim--travel': morph.phase.value !== 'none' }"
      />
      <!-- The phone editor ends where the on-screen keyboard begins, and the iOS keyboard is
           translucent: the note's colour goes on down behind it instead of the grid. -->
      <div
        v-if="open && phone && !morph.travelling.value"
        class="fixed inset-x-0 top-[calc(var(--viewport-top,0px)+var(--viewport-height,100dvh))] bottom-0 z-30"
        :style="{ background: noteBackground(form?.color ?? 'default') }"
        aria-hidden="true"
        data-testid="editor-underlay"
      />
      <DialogContent
        v-if="shown"
        ref="content"
        class="note-editor fixed inset-x-0 top-[var(--viewport-top,0px)] z-30 flex h-[var(--viewport-height,100dvh)] flex-col overflow-hidden bg-bg outline-none sm:inset-auto sm:top-[10dvh] sm:left-1/2 sm:h-auto sm:max-h-[80dvh] sm:w-[600px] sm:-translate-x-1/2 sm:border sm:border-line sm:shadow-float"
        :class="{
          'note-editor--morph': morph.phase.value === 'waiting' || morph.phase.value === 'growing',
          'opacity-0': morph.phase.value === 'waiting',
          'note-editor--hold': morph.phase.value === 'shrinking',
        }"
        :style="morph.phase.value === 'none' ? undefined : noteSurface(form?.color ?? 'default')"
        :aria-describedby="undefined"
        data-testid="editor"
        :data-morph="morph.phase.value"
        @open-auto-focus="openAutoFocus"
        @close-auto-focus="closeAutoFocus"
        @interact-outside="keepOpenForSheet"
      >
        <DialogTitle class="sr-only">{{ $t('note.editor') }}</DialogTitle>
        <NoteForm
          :key="shown.id"
          ref="form"
          :note-id="shown.id === 'new' ? null : shown.id"
          :type="shown.type"
          :autofocus="autofocus"
          back
          :label-ids="shown.label ? [shown.label] : undefined"
          @close="close"
        />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
