<script setup lang="ts">
import { computed } from 'vue'
import { iconFor } from '@/icons'
import { colorVar } from '@/palette'

/** A dataset's icon in its colour, the only place the colour shows (SPEC 12). */
const props = defineProps<{ icon: string; color: string; size?: number }>()
const component = computed(() => iconFor(props.icon))
</script>

<template>
  <component
    :is="component"
    :size="size ?? 20"
    class="shrink-0"
    :style="{ color: colorVar(color) }"
    aria-hidden="true"
  />
</template>
