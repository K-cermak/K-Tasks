<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { X } from '@lucide/vue'
import type { LocalLabel } from '@/db/schema'
import { setNoteLabel } from '@/db/labels'
import { noteLine, type NoteColor } from '@/notes'
import { useSnackbarStore } from '@/stores/snackbar'

const props = defineProps<{
  noteId: string
  labels: LocalLabel[]
  color: NoteColor
  limit?: number
  /**
   * Offers the remove button on touch screens too, where no hover reveals it. Off on cards, where
   * it sat next to the chip that opens the label and one mis-tap removed the label.
   */
  removableOnTouch?: boolean
}>()

const router = useRouter()
const { t } = useI18n()
const snackbar = useSnackbarStore()

async function remove(label: LocalLabel): Promise<void> {
  await setNoteLabel(props.noteId, label.id, false)
  snackbar.show(t('labels.removed'), {
    label: t('common.undo'),
    run: () => setNoteLabel(props.noteId, label.id, true),
  })
}
</script>

<template>
  <ul v-if="labels.length" class="flex flex-wrap gap-1.5" data-testid="label-chips">
    <li
      v-for="label in labels.slice(0, limit ?? labels.length)"
      :key="label.id"
      class="group/chip flex min-h-6 max-w-full items-center border text-meta text-ink"
      :class="removableOnTouch && 'pointer-coarse:min-h-8'"
      :style="{ borderColor: noteLine(color) }"
    >
      <button
        type="button"
        class="ui-hit min-w-0 cursor-pointer self-stretch px-1.5"
        data-testid="label-chip"
        @click.stop="router.push(`/label/${label.id}`)"
      >
        <span class="block truncate">{{ label.name }}</span>
      </button>
      <button
        type="button"
        class="ui-hit hidden size-5 shrink-0 cursor-pointer place-items-center text-muted group-hover/chip:grid hover:text-ink"
        :class="removableOnTouch && 'pointer-coarse:grid pointer-coarse:size-8'"
        :aria-label="$t('labels.remove', { name: label.name })"
        data-testid="label-remove"
        @click.stop="remove(label)"
      >
        <X :size="12" />
      </button>
    </li>
    <li
      v-if="limit && labels.length > limit"
      class="ui-meta flex min-h-6 items-center border px-1.5"
      :style="{ borderColor: noteLine(color) }"
    >
      +{{ labels.length - limit }}
    </li>
  </ul>
</template>
