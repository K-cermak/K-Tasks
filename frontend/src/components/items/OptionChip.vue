<script setup lang="ts">
import { colorVar } from '@/palette'

/** A select, multi-select or status value: a square of the option's colour and its name (SPEC 12). */
defineProps<{ name: string; color: string }>()
</script>

<template>
  <span
    class="inline-flex h-[22px] max-w-full items-center gap-1.5 border border-line px-[7px] text-meta leading-none whitespace-nowrap text-ink"
  >
    <i class="size-2 shrink-0" :style="{ background: colorVar(color) }" aria-hidden="true" />
    <span class="truncate">{{ name }}</span>
  </span>
</template>
