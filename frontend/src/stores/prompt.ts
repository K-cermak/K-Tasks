import { defineStore } from 'pinia'
import { shallowRef } from 'vue'

export interface PromptRequest {
  title: string
  label: string
  value: string
  confirmLabel: string
  maxLength: number
  resolve: (value: string | null) => void
}

/** One dialog asking for a line of text, such as a new name; ask() resolves with it or null. */
export const usePromptStore = defineStore('prompt', () => {
  const request = shallowRef<PromptRequest | null>(null)

  function ask(options: Omit<PromptRequest, 'resolve' | 'maxLength'> & { maxLength?: number }) {
    request.value?.resolve(null)
    return new Promise<string | null>((resolve) => {
      request.value = { maxLength: 200, ...options, resolve }
    })
  }

  function answer(value: string | null): void {
    request.value?.resolve(value)
    request.value = null
  }

  return { request, ask, answer }
})
