<script setup lang="ts">
import { Star } from '@lucide/vue'

/** Five small stars, the value's filled in ink (SPEC 12). */
defineProps<{ value: number; size?: number }>()
</script>

<template>
  <span
    class="inline-flex gap-px text-ink"
    role="img"
    :aria-label="$t('values.rating', { n: value })"
  >
    <Star
      v-for="n in 5"
      :key="n"
      :size="size ?? 12"
      :class="n <= value ? 'fill-current' : 'text-line-hover'"
      aria-hidden="true"
    />
  </span>
</template>
