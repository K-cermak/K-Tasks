<script setup lang="ts">
import { ref } from 'vue'
import { useSheetDrag } from '@/composables/useSheetDrag'

/** The grab handle of a bottom sheet (.ui-sheet); the whole sheet can be dragged down to close. */
const emit = defineEmits<{ close: [] }>()

const handle = ref<HTMLElement | null>(null)
useSheetDrag(handle, () => emit('close'))
</script>

<template>
  <div ref="handle" class="ui-sheet__handle" aria-hidden="true" data-testid="sheet-handle" />
</template>
