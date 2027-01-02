<script setup lang="ts">
import { computed } from 'vue'
import { DropdownMenuItem, DropdownMenuSeparator } from 'reka-ui'
import { ChevronDown } from '@lucide/vue'
import { formatCalc } from '@/display'
import { calcsFor } from '@/query/catalog'
import type { CalcResult } from '@/query/calc'
import UiMenu from '@/components/ui/UiMenu.vue'
import { menuItem } from '@/components/ui/menu'

/** A footer cell: the calculation chosen for a column and its result, or a menu to pick one. */
const props = defineProps<{
  property: { id: string; name: string; type: string; config: object } | undefined
  /** The ref the calculation is keyed by: a property ID or `title`. */
  refId: string
  calc: string | undefined
  result: CalcResult | undefined
  hasDone: boolean
  /** Only shows the result. */
  fixed?: boolean
}>()
const emit = defineEmits<{ set: [calc: string | null] }>()

const choices = computed(() => calcsFor(props.property?.type ?? 'title', props.hasDone))
const text = computed(() =>
  props.calc ? formatCalc(props.result, props.calc, props.property) : '',
)
</script>

<template>
  <div
    v-if="fixed"
    class="flex h-full items-center justify-end gap-1.5 px-2.5 text-meta text-muted"
  >
    <template v-if="calc">
      <span>{{ $t(`views.calcs.${calc}`) }}</span>
      <b class="font-medium text-ink tabular-nums">{{ text }}</b>
    </template>
  </div>
  <UiMenu
    v-else
    :label="$t('views.calc.for', { name: property?.name ?? $t('properties.titleName') })"
    trigger-class="flex h-full w-full cursor-pointer items-center justify-end gap-1.5 px-2.5 text-meta text-muted hover:text-ink"
  >
    <template #trigger>
      <template v-if="calc">
        <span>{{ $t(`views.calcs.${calc}`) }}</span>
        <b class="font-medium text-ink tabular-nums">{{ text }}</b>
      </template>
      <!-- Offered on hover, so a footer without calculations stays empty; touch has no hover. -->
      <span
        v-else
        class="opacity-0 group-hover/footer:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100"
      >
        {{ $t('views.calc.add') }}<ChevronDown :size="12" class="ms-1 inline" />
      </span>
    </template>
    <DropdownMenuItem
      v-for="choice in choices"
      :key="choice"
      :class="menuItem"
      @select="emit('set', choice)"
    >
      {{ $t(`views.calcs.${choice}`) }}
    </DropdownMenuItem>
    <template v-if="calc">
      <DropdownMenuSeparator class="ui-menu-separator" />
      <DropdownMenuItem :class="menuItem" @select="emit('set', null)">
        {{ $t('views.calc.none') }}
      </DropdownMenuItem>
    </template>
  </UiMenu>
</template>
