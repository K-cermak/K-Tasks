<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Check, Plus } from '@lucide/vue'
import { useSheet } from '@/composables/useSheet'
import { addOption } from '@/db/datasets'
import { foldName } from '@/db/names'
import type { LocalOption, LocalProperty } from '@/db/schema'
import { colorVar } from '@/palette'
import { floatingPanel } from '@/components/ui/menu'
import SheetBackdrop from '@/components/ui/SheetBackdrop.vue'
import SheetHandle from '@/components/ui/SheetHandle.vue'

/**
 * Choosing options of a select, status or multi-select value: typing filters them, and a name no
 * option has yet can be added as a new one. A status lists its options by group.
 */
const props = defineProps<{
  property: LocalProperty
  options: LocalOption[]
  /** The chosen option IDs. */
  chosen: string[]
  label: string
}>()
const emit = defineEmits<{ toggle: [id: string, on: boolean]; clear: [] }>()

const open = ref(false)
const sheet = useSheet(open)
const query = ref('')
watch(open, (value) => {
  if (value) query.value = ''
})
const multi = computed(() => props.property.type === 'multi')

const GROUPS = ['todo', 'progress', 'done']
const shown = computed(() => {
  const q = foldName(query.value)
  const list = q ? props.options.filter((o) => foldName(o.name).includes(q)) : [...props.options]
  if (props.property.type === 'status') {
    list.sort((a, b) => GROUPS.indexOf(a.group ?? '') - GROUPS.indexOf(b.group ?? ''))
  }
  return list
})
const canCreate = computed(() => {
  const q = foldName(query.value)
  return q.length > 0 && !props.options.some((o) => foldName(o.name) === q)
})

function pick(option: LocalOption): void {
  const on = !props.chosen.includes(option.id)
  emit('toggle', option.id, on)
  if (!multi.value) open.value = false
}

async function create(): Promise<void> {
  const name = query.value.trim()
  if (!name) return
  const id = await addOption(props.property, name.slice(0, 100))
  query.value = ''
  emit('toggle', id, true)
  if (!multi.value) open.value = false
}

function onEnter(): void {
  if (canCreate.value) void create()
  else if (shown.value[0]) pick(shown.value[0])
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <slot />
    </PopoverTrigger>
    <PopoverPortal>
      <SheetBackdrop v-if="sheet" class="z-50" :open="open" @close="open = false" />
      <PopoverContent
        :class="sheet ? 'ui-sheet' : [floatingPanel, 'w-[280px] p-1']"
        align="start"
        :side-offset="4"
        data-testid="option-picker"
      >
        <SheetHandle v-if="sheet" @close="open = false" />
        <div :class="sheet && 'px-2 pb-4'">
          <input
            v-model="query"
            class="ui-input mb-1 w-full"
            :placeholder="$t('values.searchOrCreate')"
            :aria-label="label"
            maxlength="100"
            data-testid="option-search"
            @keydown.enter.prevent="onEnter"
          />
          <div
            class="max-h-[300px] overflow-y-auto"
            role="listbox"
            :aria-multiselectable="multi"
            :aria-label="label"
          >
            <template v-for="(option, index) in shown" :key="option.id">
              <div
                v-if="property.type === 'status' && option.group !== shown[index - 1]?.group"
                class="px-2 pt-2 pb-1 text-meta font-medium tracking-[0.06em] text-muted uppercase"
              >
                {{ $t(`views.statusGroups.${option.group}`) }}
              </div>
              <button
                type="button"
                role="option"
                :aria-selected="chosen.includes(option.id)"
                class="ui-menu-item w-full"
                @click="pick(option)"
              >
                <i class="size-2 shrink-0" :style="{ background: colorVar(option.color) }" />
                <span class="min-w-0 flex-1 truncate text-start">{{ option.name }}</span>
                <Check v-if="chosen.includes(option.id)" :size="16" />
              </button>
            </template>
            <button
              v-if="canCreate"
              type="button"
              class="ui-menu-item w-full"
              data-testid="option-create"
              @click="create"
            >
              <Plus :size="16" />
              <span class="truncate">{{ $t('values.createOption', { name: query.trim() }) }}</span>
            </button>
            <button
              v-if="chosen.length && !query"
              type="button"
              class="ui-menu-item w-full text-muted"
              @click="((open = false), emit('clear'))"
            >
              {{ $t('values.clear') }}
            </button>
          </div>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
