<script setup lang="ts">
import branding from '@branding'
import { useTitle } from '@/composables/useTitle'
import { useInstanceStore } from '@/stores/instance'

const props = defineProps<{ title: string; description?: string }>()

// The set-up's title already has the app's name.
useTitle(() => (props.title.includes(branding.name) ? undefined : props.title))

const instance = useInstanceStore()
</script>

<template>
  <!-- On phones the form starts near the top, so the keyboard rising under it leaves the button
       in sight; from 640 px it is centred. -->
  <main
    class="mx-auto flex min-h-dvh w-full max-w-[400px] flex-col justify-start gap-8 px-4 pt-[calc(env(safe-area-inset-top)+40px)] pb-[max(40px,env(safe-area-inset-bottom))] sm:justify-center sm:pt-[calc(40px+env(safe-area-inset-top))] sm:pb-10"
  >
    <header class="flex flex-col gap-2">
      <p class="text-label font-medium text-muted">{{ branding.name }}</p>
      <h1 class="text-xl leading-tight">{{ title }}</h1>
      <p v-if="description" class="text-muted">{{ description }}</p>
    </header>
    <slot />
    <footer v-if="instance.config" class="ui-meta" data-testid="version">
      {{ $t('home.version', { version: instance.config.version }) }}
    </footer>
  </main>
</template>
