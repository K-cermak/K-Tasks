<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useOpenItem } from '@/composables/useOpenItem'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'reka-ui'
import { Copy, FolderInput, PanelRightOpen, Star, Trash2, Undo2 } from '@lucide/vue'
import { trashItems } from '@/actions'
import { duplicateItem, restoreItem } from '@/db/items'
import { update } from '@/db/repo'
import { db, type LocalItem } from '@/db/schema'
import { useSyncStore } from '@/stores/sync'
import { menuItem, menuPanel } from '@/components/ui/menu'
import MoveDialog from './MoveDialog.vue'

/**
 * The menu a right click opens over an item in any layout (SPEC 8.4): what the detail's menu
 * offers, plus Open and Star. Desktop only; on touch a long press selects or drags instead.
 */
const route = useRoute()
const router = useRouter()
const sync = useSyncStore()

const open = ref(false)
const item = ref<LocalItem | null>(null)
const at = ref({ x: 0, y: 0 })
const moving = ref(false)
let returnTo: HTMLElement | null = null

async function onContextMenu(event: MouseEvent): Promise<void> {
  if ((event as PointerEvent).pointerType === 'touch' || !matchMedia('(pointer: fine)').matches) {
    return
  }
  const target = event.target as Element | null
  if (!target) return
  // A field being written in keeps the browser's own menu, for spelling and pasting; a list row's
  // title is a field too, but one not yet in use opens this menu.
  const field = target.closest('input, textarea, select, [contenteditable="true"]')
  if (field && field === focusedBeforePress) return
  const row = target.closest<HTMLElement>('[data-item]')
  if (!row?.dataset.item) return
  event.preventDefault()
  const found = await db.items.get(row.dataset.item)
  if (!found) return
  returnTo = focusedBeforePress instanceof HTMLElement ? focusedBeforePress : null
  item.value = found
  at.value = { x: event.clientX, y: event.clientY }
  open.value = false
  await nextTick()
  open.value = true
}
function listener(event: MouseEvent): void {
  void onContextMenu(event)
}
// The right button focuses a field before the menu event comes, so what had the focus is noted
// as it goes down.
let focusedBeforePress: Element | null = null
function onPointerDown(event: PointerEvent): void {
  if (event.button === 2) focusedBeforePress = document.activeElement
}
onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('contextmenu', listener)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true)
  document.removeEventListener('contextmenu', listener)
})

const openInPanel = useOpenItem()
function openItem(): void {
  if (item.value) openInPanel(item.value.id)
}

async function duplicate(): Promise<void> {
  if (item.value && sync.hasRoom()) await duplicateItem(item.value.id)
}

async function trash(): Promise<void> {
  if (!item.value) return
  const id = item.value.id
  if (route.query.item === id) {
    const { item: _open, ...query } = route.query
    await router.replace({ query })
  }
  await trashItems([id])
}

function onCloseAutoFocus(event: Event): void {
  event.preventDefault()
  if (!moving.value) returnTo?.focus({ preventScroll: true })
}
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <!-- An invisible point under the cursor for the menu to open from. -->
    <DropdownMenuTrigger
      as="span"
      class="pointer-events-none fixed size-0"
      :style="{ left: `${at.x}px`, top: `${at.y}px` }"
      tabindex="-1"
      aria-hidden="true"
    />
    <DropdownMenuPortal>
      <DropdownMenuContent
        v-if="item"
        :class="menuPanel"
        align="start"
        side="bottom"
        :side-offset="2"
        :collision-padding="8"
        data-testid="item-context-menu"
        @close-auto-focus="onCloseAutoFocus"
      >
        <template v-if="item.trashed_at !== null">
          <DropdownMenuItem :class="menuItem" @select="restoreItem(item.id)">
            <Undo2 :size="16" />{{ $t('trash.restore') }}
          </DropdownMenuItem>
        </template>
        <template v-else>
          <DropdownMenuItem :class="menuItem" @select="openItem">
            <PanelRightOpen :size="16" />{{ $t('items.open') }}
          </DropdownMenuItem>
          <DropdownMenuCheckboxItem
            :class="menuItem"
            :model-value="item.starred"
            @update:model-value="(starred: boolean) => update('item', item!.id, { starred })"
          >
            <Star :size="16" :fill="item.starred ? 'currentColor' : 'none'" />{{ $t('items.star') }}
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator class="ui-menu-separator" />
          <DropdownMenuItem :class="menuItem" @select="moving = true">
            <FolderInput :size="16" />{{ $t('items.moveTo') }}
          </DropdownMenuItem>
          <DropdownMenuItem :class="menuItem" @select="duplicate">
            <Copy :size="16" />{{ $t('items.duplicate') }}
          </DropdownMenuItem>
          <DropdownMenuSeparator class="ui-menu-separator" />
          <DropdownMenuItem :class="[menuItem, 'text-danger']" @select="trash">
            <Trash2 :size="16" />{{ $t('items.moveToTrash') }}
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
  <MoveDialog v-if="item" v-model:open="moving" :items="[item]" />
</template>
