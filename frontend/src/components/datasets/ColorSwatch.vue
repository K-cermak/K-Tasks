<script setup lang="ts">
import { ref } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { PALETTE, colorVar } from '@/palette'
import { floatingPanel } from '@/components/ui/menu'

/** An option's colour as a square that opens the palette (SPEC 12). */
defineProps<{ label: string }>()
const color = defineModel<string>({ required: true })
const open = ref(false)
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger
      class="grid size-8 shrink-0 cursor-pointer place-items-center"
      :aria-label="label"
      :title="label"
    >
      <i class="size-3.5" :style="{ background: colorVar(color) }" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent :class="[floatingPanel, 'z-60 p-2']" align="start" :side-offset="2">
        <div class="grid grid-cols-7 gap-1.5" role="radiogroup" :aria-label="label">
          <button
            v-for="hue in PALETTE"
            :key="hue"
            type="button"
            role="radio"
            :aria-checked="color === hue"
            :aria-label="$t(`colors.${hue}`)"
            :title="$t(`colors.${hue}`)"
            class="size-[22px] cursor-pointer outline-offset-2 aria-checked:outline-2 aria-checked:outline-ink pointer-coarse:size-8"
            :style="{ background: colorVar(hue) }"
            @click="((color = hue), (open = false))"
          />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
