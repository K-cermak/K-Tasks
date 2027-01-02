<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Ban, ChevronDown } from '@lucide/vue'
import {
  ICONS,
  ICON_CATEGORIES,
  allIcons,
  loadIcons,
  type IconCategory,
  type IconEntry,
} from '@/icons'
import { searchIcons } from '@/iconSearch'

/** The icons of the picker: a search field over the basic icons and the categories (SPEC 12). */
const icon = defineModel<string>({ required: true })
defineProps<{ optional?: boolean }>()

const { t, locale } = useI18n()
const query = ref('')
const field = ref<HTMLInputElement | null>(null)
void loadIcons()

const basic: IconEntry[] = Object.entries(ICONS).map(([key, component]) => ({
  key,
  component,
  categories: [],
  tags: '',
}))
const categoryNames = computed(
  () =>
    Object.fromEntries(ICON_CATEGORIES.map((c) => [c, t(`iconCategories.${c}`)])) as Record<
      IconCategory,
      string
    >,
)
// Only an open section is in the page, since the whole set is over two thousand drawings.
const sections = computed(() => {
  const all = [...(allIcons.value?.values() ?? [])]
  return [
    { key: 'basic', name: t('iconCategories.basic'), icons: basic },
    ...ICON_CATEGORIES.map((key) => ({
      key,
      name: categoryNames.value[key],
      icons: all.filter((entry) => entry.categories.includes(key)),
    })).filter((section) => section.icons.length),
  ]
})
const opened = reactive(new Set<string>(['basic']))
function toggle(key: string): void {
  if (!opened.delete(key)) opened.add(key)
}

const searching = computed(() => query.value.trim() !== '')
const found = computed(() =>
  searchIcons(allIcons.value?.values() ?? basic, query.value, categoryNames.value),
)

const nameOf = (key: string) => key.replaceAll('-', ' ')
const grid = 'grid grid-cols-[repeat(auto-fill,minmax(36px,1fr))] gap-0.5'
const tile =
  'grid size-9 cursor-pointer place-items-center text-muted hover:bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))] aria-checked:bg-[color-mix(in_srgb,var(--ink)_8%,var(--bg))] aria-checked:text-ink'

defineExpose({ focus: () => field.value?.focus() })
</script>

<template>
  <input
    ref="field"
    v-model="query"
    type="search"
    class="ui-input shrink-0 [&::-webkit-search-cancel-button]:hidden"
    :placeholder="$t('datasets.searchIcons')"
    :aria-label="$t('datasets.searchIcons')"
    autocomplete="off"
    data-testid="icon-search"
  />
  <div
    class="mt-2 h-[300px] min-h-24 overflow-y-auto overscroll-contain max-sm:h-[45dvh]"
    data-testid="icon-list"
  >
    <template v-if="searching">
      <div v-if="found.length" :class="grid" role="radiogroup" :aria-label="$t('datasets.icon')">
        <button
          v-for="entry in found"
          :key="entry.key"
          type="button"
          role="radio"
          :aria-checked="icon === entry.key"
          :aria-label="nameOf(entry.key)"
          :title="nameOf(entry.key)"
          :class="tile"
          @click="icon = entry.key"
        >
          <component :is="entry.component" :size="18" />
        </button>
      </div>
      <p v-else class="py-2 text-label text-muted" role="status" data-testid="no-icons">
        {{ $t('search.nothing', { query: query.trim() }) }}
        <!-- The names and keywords come from Lucide and stay English. -->
        <template v-if="locale !== 'en'">{{ $t('datasets.iconsInEnglish') }}</template>
      </p>
    </template>
    <template v-else>
      <div v-for="section in sections" :key="section.key" class="pb-2">
        <button
          type="button"
          class="ui-disclosure ui-hit py-1.5"
          :aria-expanded="opened.has(section.key)"
          :data-testid="`icons-${section.key}`"
          @click="toggle(section.key)"
        >
          <ChevronDown class="ui-disclosure__icon" />
          {{ section.name }}
        </button>
        <div
          v-if="opened.has(section.key)"
          :class="grid"
          role="radiogroup"
          :aria-label="section.name"
        >
          <button
            v-if="optional && section.key === 'basic'"
            type="button"
            role="radio"
            :aria-checked="!icon"
            :aria-label="$t('pages.noIcon')"
            :title="$t('pages.noIcon')"
            :class="tile"
            data-testid="no-icon"
            @click="icon = ''"
          >
            <Ban :size="18" />
          </button>
          <button
            v-for="entry in section.icons"
            :key="entry.key"
            type="button"
            role="radio"
            :aria-checked="icon === entry.key"
            :aria-label="nameOf(entry.key)"
            :title="nameOf(entry.key)"
            :class="tile"
            @click="icon = entry.key"
          >
            <component :is="entry.component" :size="18" />
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
