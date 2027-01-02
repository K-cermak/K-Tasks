<script setup lang="ts">
import { computed, onMounted, ref, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import {
  ArrowUpDown,
  Eye,
  LayoutGrid,
  ListChecks,
  ListFilter,
  Rows3,
  Sheet,
  SlidersHorizontal,
  SquareKanban,
} from '@lucide/vue'
import type { DatasetData } from '@/composables/useDataset'
import { useMediaQuery } from '@/composables/useMediaQuery'
import type { ViewSettings } from '@/composables/useView'
import { floatingPanel } from '@/components/ui/menu'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import UiSheet from '@/components/ui/UiSheet.vue'
import FilterPanel from './FilterPanel.vue'
import GroupPanel from './GroupPanel.vue'
import OptionsPanel from './OptionsPanel.vue'
import PropsPanel from './PropsPanel.vue'
import SortPanel from './SortPanel.vue'

/**
 * The tools of a view (SPEC 6.1, 7.3): Filter, Sort, Group, Properties and the other options,
 * each in a popover beside its button on a desktop, all in one sheet on a phone or in a narrow block.
 */
const props = defineProps<{
  data: DatasetData
  view: ViewSettings
  /** Labels next to the icons, where there is room. */
  labels?: boolean
  /** Also offers the layout, for a view without a layout switch of its own. */
  withLayout?: boolean
  /** Tighter, as in a block's header. */
  compact?: boolean
  /** One button for all of them, where they would not fit side by side. */
  narrow?: boolean
}>()
const emit = defineEmits<{ update: [fields: Record<string, unknown>]; editProperties: [] }>()

const { t } = useI18n()
const phone = useMediaQuery('(max-width: 639px)')
const single = computed(() => phone.value || props.narrow)
// The panels stay over the content: a wide filter panel aligned to its button would otherwise reach
// over the drawer.
const content = ref<Element | null>(null)
onMounted(() => (content.value = document.querySelector('main')))

type Tool = 'filter' | 'sort' | 'group' | 'props' | 'options'
const tools = computed<
  { key: Tool; icon: Component; label: string; active: boolean; count?: number }[]
>(() => [
  {
    key: 'filter',
    icon: ListFilter,
    label: t('views.filter.button'),
    active: !!props.view.filter?.items.length,
    count: props.view.filter?.items.length || undefined,
  },
  {
    key: 'sort',
    icon: ArrowUpDown,
    label: t('views.sort.button'),
    active: props.view.sorts.length > 0,
    count: props.view.sorts.length || undefined,
  },
  { key: 'group', icon: Rows3, label: t('views.group.button'), active: !!props.view.group },
  { key: 'props', icon: Eye, label: t('views.props.button'), active: false },
  { key: 'options', icon: SlidersHorizontal, label: t('views.options.button'), active: false },
])
const open = ref<Tool | null>(null)
const sheet = ref(false)
const tab = ref<Tool>('filter')

const layouts = computed(() => [
  { value: 'list', label: t('views.layouts.list'), icon: ListChecks },
  { value: 'table', label: t('views.layouts.table'), icon: Sheet },
  { value: 'board', label: t('views.layouts.board'), icon: SquareKanban },
  { value: 'gallery', label: t('views.layouts.gallery'), icon: LayoutGrid },
])

function update(fields: Record<string, unknown>): void {
  emit('update', fields)
}

function editProperties(): void {
  open.value = null
  sheet.value = false
  emit('editProperties')
}

const tool =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 px-2.5 text-label whitespace-nowrap text-muted hover:text-ink aria-pressed:font-medium aria-pressed:text-ink [&[aria-pressed=true]_svg]:text-accent pointer-coarse:h-11'
</script>

<template>
  <div class="flex items-center gap-0.5" data-testid="view-tools">
    <template v-if="!single">
      <PopoverRoot
        v-for="item in tools"
        :key="item.key"
        :open="open === item.key"
        @update:open="(value) => (open = value ? item.key : null)"
      >
        <PopoverTrigger
          :class="[tool, compact && 'px-1.5']"
          :aria-pressed="item.active || open === item.key"
          :title="item.label"
          :data-testid="`tool-${item.key}`"
        >
          <component :is="item.icon" :size="16" />
          <span :class="labels ? 'max-lg:sr-only' : 'sr-only'">{{ item.label }}</span>
          <span v-if="item.count" class="ui-numeric text-meta">{{ item.count }}</span>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            :class="[floatingPanel, 'max-h-[min(70vh,560px)] overflow-y-auto p-3']"
            :style="{ width: item.key === 'filter' ? 'min(600px, 92vw)' : '360px' }"
            align="end"
            :side-offset="4"
            :collision-padding="12"
            :collision-boundary="content"
          >
            <FilterPanel v-if="item.key === 'filter'" :data="data" :view="view" @update="update" />
            <SortPanel v-else-if="item.key === 'sort'" :data="data" :view="view" @update="update" />
            <GroupPanel
              v-else-if="item.key === 'group'"
              :data="data"
              :view="view"
              @update="update"
            />
            <PropsPanel
              v-else-if="item.key === 'props'"
              :data="data"
              :view="view"
              @update="update"
              @edit="editProperties"
            />
            <template v-else>
              <div v-if="withLayout" class="mb-3">
                <UiSegmented
                  :model-value="view.layout"
                  :options="layouts"
                  :label="$t('views.layout')"
                  @update:model-value="(layout) => update({ layout })"
                />
              </div>
              <OptionsPanel :view="view" @update="update" />
            </template>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
    </template>
    <template v-else>
      <button
        type="button"
        :class="[tool, narrow && 'px-1.5']"
        :aria-pressed="tools.some((t) => t.active)"
        :aria-label="$t('views.settings')"
        data-testid="view-settings"
        @click="sheet = true"
      >
        <SlidersHorizontal :size="18" />
      </button>
      <UiSheet v-model:open="sheet" :title="$t('views.settings')">
        <div class="flex flex-col gap-4">
          <UiSegmented
            v-if="withLayout"
            :model-value="view.layout"
            :options="layouts"
            :label="$t('views.layout')"
            @update:model-value="(layout) => update({ layout })"
          />
          <div class="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
            <button
              v-for="item in tools"
              :key="item.key"
              type="button"
              role="tab"
              :aria-selected="tab === item.key"
              class="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 border-transparent px-2 text-label text-muted aria-selected:border-ink aria-selected:text-ink"
              @click="tab = item.key"
            >
              <component :is="item.icon" :size="16" />{{ item.label }}
              <span v-if="item.count" class="ui-numeric text-meta">{{ item.count }}</span>
            </button>
          </div>
          <FilterPanel v-if="tab === 'filter'" :data="data" :view="view" @update="update" />
          <SortPanel v-else-if="tab === 'sort'" :data="data" :view="view" @update="update" />
          <GroupPanel v-else-if="tab === 'group'" :data="data" :view="view" @update="update" />
          <PropsPanel
            v-else-if="tab === 'props'"
            :data="data"
            :view="view"
            @update="update"
            @edit="editProperties"
          />
          <OptionsPanel v-else :view="view" @update="update" />
        </div>
      </UiSheet>
    </template>
  </div>
</template>
