<script setup lang="ts">
import { useTitle } from '@/composables/useTitle'

useTitle(undefined)
</script>

<template>
  <main class="grid min-h-dvh place-items-center px-4 text-muted">
    <p>{{ $t('notFound') }}</p>
  </main>
</template>
