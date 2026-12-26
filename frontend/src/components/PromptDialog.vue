<script setup lang="ts">
import { ref, watch } from 'vue'
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { useBackDismiss } from '@/composables/useBackDismiss'
import { usePromptStore } from '@/stores/prompt'
import UiButton from '@/components/ui/UiButton.vue'

const prompt = usePromptStore()
const value = ref('')
watch(
  () => prompt.request,
  (request) => (value.value = request?.value ?? ''),
)
useBackDismiss(
  () => prompt.request !== null,
  () => prompt.answer(null),
)

function submit(): void {
  if (value.value.trim()) prompt.answer(value.value.trim())
}
</script>

<template>
  <DialogRoot :open="prompt.request !== null" @update:open="(open) => !open && prompt.answer(null)">
    <DialogPortal>
      <DialogOverlay class="ui-overlay ui-overlay--alert" />
      <DialogContent v-if="prompt.request" class="ui-dialog ui-dialog--alert">
        <form class="flex flex-col gap-4" @submit.prevent="submit">
          <DialogTitle class="ui-dialog__title">{{ prompt.request.title }}</DialogTitle>
          <DialogDescription class="sr-only">{{ prompt.request.label }}</DialogDescription>
          <input
            v-model="value"
            class="ui-input"
            :aria-label="prompt.request.label"
            :maxlength="prompt.request.maxLength"
            autofocus
            data-testid="prompt-input"
          />
          <div class="ui-dialog__actions">
            <UiButton @click="prompt.answer(null)">{{ $t('common.cancel') }}</UiButton>
            <UiButton type="submit" variant="primary" :disabled="!value.trim()">
              {{ prompt.request.confirmLabel }}
            </UiButton>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
