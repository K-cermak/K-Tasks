<script setup lang="ts">
import { ref } from 'vue'
import { PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { SmilePlus } from '@lucide/vue'
import { PALETTE, colorVar } from '@/palette'
import { useSheet } from '@/composables/useSheet'
import { floatingPanel } from '@/components/ui/menu'
import SheetBackdrop from '@/components/ui/SheetBackdrop.vue'
import SheetHandle from '@/components/ui/SheetHandle.vue'
import DatasetIcon from './DatasetIcon.vue'
import IconGrid from './IconGrid.vue'

/** The button with a dataset's icon that opens the icon grid and the 13 colours. */
const icon = defineModel<string>('icon', { required: true })
const color = defineModel<string>('color', { required: true })
withDefaults(
  defineProps<{
    withColor?: boolean
    /** Only the icon, as in a screen's title. */
    bare?: boolean
    /** The icon only shows; the grid opens from a menu through `open`. */
    menuOnly?: boolean
    /** The icon may be empty, as a heading's. */
    optional?: boolean
    small?: boolean
  }>(),
  { withColor: true },
)

const open = defineModel<boolean>('open', { default: false })
const sheet = useSheet(open)

const grid = ref<{ focus: () => void } | null>(null)
// Ready to search with a keyboard; on a touch screen the on-screen one waits for a tap.
function onOpenFocus(event: Event): void {
  if (matchMedia('(pointer: coarse)').matches) return
  event.preventDefault()
  grid.value?.focus()
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverAnchor
      v-if="menuOnly"
      class="grid shrink-0 place-items-center"
      :class="bare ? '-ms-1.5 size-9' : 'size-10 border border-line'"
      data-testid="icon-picker"
    >
      <DatasetIcon :icon="icon" :color="withColor ? color : 'graphite'" :size="bare ? 24 : 20" />
    </PopoverAnchor>
    <PopoverTrigger
      v-else
      class="ui-press grid shrink-0 cursor-pointer place-items-center"
      :class="small ? 'size-8' : bare ? '-ms-1.5 size-9' : 'size-10 border border-line'"
      :aria-label="$t('datasets.iconAndColor')"
      :title="$t('datasets.iconAndColor')"
      data-testid="icon-picker"
    >
      <SmilePlus v-if="optional && !icon" :size="18" class="text-faint" aria-hidden="true" />
      <DatasetIcon
        v-else
        :icon="icon"
        :color="withColor ? color : 'graphite'"
        :size="small ? 18 : bare ? 24 : 20"
      />
    </PopoverTrigger>
    <PopoverPortal>
      <SheetBackdrop v-if="sheet" class="z-50" :open="open" @close="open = false" />
      <PopoverContent
        :class="sheet ? 'ui-sheet' : [floatingPanel, 'w-[340px] p-3']"
        align="start"
        :side-offset="4"
        @open-auto-focus="onOpenFocus"
      >
        <SheetHandle v-if="sheet" @close="open = false" />
        <div :class="sheet && 'flex min-h-0 flex-col px-4 pb-4'">
          <div
            v-if="withColor"
            class="mb-3 flex flex-wrap gap-1.5"
            role="radiogroup"
            :aria-label="$t('datasets.color')"
          >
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
              @click="color = hue"
            />
          </div>
          <IconGrid ref="grid" v-model="icon" :optional="optional" />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
