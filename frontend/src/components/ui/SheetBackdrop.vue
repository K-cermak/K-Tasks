<script setup lang="ts">
/** The dimmed page behind a bottom sheet; a tap on it closes the sheet. */
defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <!-- Fading out, it no longer takes the taps meant for the page. -->
  <Transition
    leave-active-class="pointer-events-none transition-opacity duration-150 ease-out"
    leave-to-class="opacity-0"
  >
    <div
      v-if="open"
      class="ui-sheet-backdrop"
      aria-hidden="true"
      data-testid="sheet-backdrop"
      @click="emit('close')"
    />
  </Transition>
</template>
