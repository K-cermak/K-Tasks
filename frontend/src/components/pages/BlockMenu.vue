<script setup lang="ts">
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuSeparator,
} from 'reka-ui'
import { ArrowDown, ArrowUp, Check, Copy, Ellipsis, Maximize2, Pencil, Rows3, X } from '@lucide/vue'
import UiMenu from '@/components/ui/UiMenu.vue'
import { iconButton, menuItem } from '@/components/ui/menu'

/**
 * The menu of a block (SPEC 7.2, 7.3): the Move commands that work without a pointer, the block's
 * own actions, and Remove from page, which never deletes the dataset.
 */
withDefaults(
  defineProps<{
    label: string
    canUp: boolean
    canDown: boolean
    canNewRow: boolean
    dataset?: boolean
    /** Offers Edit with this label, for link and web blocks. */
    editLabel?: string
    /** The block's height among the sizes, for the blocks that have one; custom when dragged. */
    height?: 'small' | 'medium' | 'large' | 'custom'
    /** Whether the header shows while viewing, for the blocks that have one. */
    header?: boolean
  }>(),
  { editLabel: undefined, height: undefined, header: undefined },
)
const emit = defineEmits<{
  move: [command: 'up' | 'down' | 'newRow']
  remove: []
  open: []
  duplicate: []
  edit: []
  height: [size: 'small' | 'medium' | 'large']
  header: [show: boolean]
}>()
const SIZES = ['small', 'medium', 'large'] as const
</script>

<template>
  <UiMenu :label="label" :trigger-class="[iconButton, 'size-8']" testid="block-menu">
    <template #trigger><Ellipsis :size="16" /></template>
    <template v-if="dataset">
      <DropdownMenuItem :class="menuItem" @select="emit('open')">
        <Maximize2 :size="16" />{{ $t('pages.openDataset') }}
      </DropdownMenuItem>
      <DropdownMenuItem :class="menuItem" @select="emit('duplicate')">
        <Copy :size="16" />{{ $t('pages.duplicateBlock') }}
      </DropdownMenuItem>
      <DropdownMenuSeparator class="ui-menu-separator" />
    </template>
    <template v-if="editLabel">
      <DropdownMenuItem :class="menuItem" data-testid="edit-block" @select="emit('edit')">
        <Pencil :size="16" />{{ editLabel }}
      </DropdownMenuItem>
      <DropdownMenuSeparator class="ui-menu-separator" />
    </template>
    <DropdownMenuItem
      :class="menuItem"
      :disabled="!canUp"
      data-testid="move-up"
      @select="emit('move', 'up')"
    >
      <ArrowUp :size="16" />{{ $t('pages.moveUp') }}
    </DropdownMenuItem>
    <DropdownMenuItem
      :class="menuItem"
      :disabled="!canDown"
      data-testid="move-down"
      @select="emit('move', 'down')"
    >
      <ArrowDown :size="16" />{{ $t('pages.moveDown') }}
    </DropdownMenuItem>
    <DropdownMenuItem
      :class="menuItem"
      :disabled="!canNewRow"
      data-testid="move-new-row"
      @select="emit('move', 'newRow')"
    >
      <Rows3 :size="16" />{{ $t('pages.moveToNewRow') }}
    </DropdownMenuItem>
    <template v-if="height">
      <DropdownMenuSeparator class="ui-menu-separator" />
      <span class="ui-meta block px-3 pt-1.5 pb-1">{{ $t('pages.height') }}</span>
      <DropdownMenuItem
        v-for="size in SIZES"
        :key="size"
        :class="menuItem"
        :data-testid="`height-${size}`"
        @select="emit('height', size)"
      >
        <Check :size="16" :class="height !== size && 'invisible'" />{{
          $t(`pages.heights.${size}`)
        }}
      </DropdownMenuItem>
    </template>
    <template v-if="header !== undefined">
      <DropdownMenuSeparator class="ui-menu-separator" />
      <DropdownMenuCheckboxItem
        :model-value="header"
        :class="menuItem"
        data-testid="show-header"
        @update:model-value="(value) => emit('header', value === true)"
      >
        <span class="grid size-4 place-items-center">
          <DropdownMenuItemIndicator><Check :size="16" /></DropdownMenuItemIndicator>
        </span>
        {{ $t('pages.showHeader') }}
      </DropdownMenuCheckboxItem>
    </template>
    <DropdownMenuSeparator class="ui-menu-separator" />
    <DropdownMenuItem
      :class="[menuItem, 'text-danger']"
      data-testid="remove-block"
      @select="emit('remove')"
    >
      <X :size="16" />{{ $t('pages.remove') }}
      <span v-if="dataset" class="ui-meta ms-auto ps-3">{{ $t('pages.datasetStays') }}</span>
    </DropdownMenuItem>
  </UiMenu>
</template>
