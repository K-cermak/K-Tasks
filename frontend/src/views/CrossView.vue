<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { CalendarDays, Star, Sun } from '@lucide/vue'
import { crossGroups, useCross, type CrossItem, type CrossKind } from '@/composables/useCross'
import { formatDate } from '@/display'
import { setDone } from '@/db/items'
import { update } from '@/db/repo'
import { screens } from '@/screens'
import { useLibraryStore } from '@/stores/library'
import EmptyState from '@/components/EmptyState.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'
import ValueView from '@/components/items/ValueView.vue'

/**
 * Today, Upcoming and Starred (SPEC 12): items across all datasets, grouped by when they are due or
 * by dataset, each with its dataset; subtasks are items of their own with the parent as context.
 */
const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()
const library = useLibraryStore()
const kind = computed(() => String(route.name) as CrossKind)
const { items, today } = useCross(() => kind.value)

const groups = computed(() =>
  crossGroups(
    kind.value,
    items.value,
    today.value,
    {
      overdue: t('cross.overdue'),
      today: t('dates.today'),
      day: (date) => {
        const [y, m, d] = date.split('-').map(Number) as [number, number, number]
        const long = new Intl.DateTimeFormat(locale.value, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          timeZone: 'UTC',
        }).format(new Date(Date.UTC(y, m - 1, d)))
        return formatDate(date, today.value) === t('dates.tomorrow')
          ? `${t('dates.tomorrow')} · ${long}`
          : long
      },
      month: (key) => {
        const [y, m] = key.split('-').map(Number) as [number, number]
        return new Intl.DateTimeFormat(locale.value, {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(Date.UTC(y, m - 1, 1)))
      },
    },
    library.active.map((d) => d.id),
  ),
)

const title = computed(() => t(screens[kind.value]!.title))
const icon = computed(() => ({ today: Sun, upcoming: CalendarDays, starred: Star })[kind.value])
const subtitle = computed(() => {
  if (kind.value !== 'today') return t(`cross.${kind.value}Hint`)
  const [y, m, d] = today.value.split('-').map(Number) as [number, number, number]
  return new Intl.DateTimeFormat(locale.value, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)))
})

function open(entry: CrossItem): void {
  void router.push({ query: { ...route.query, item: entry.item.id } })
}

const checkable = (entry: CrossItem) => !!entry.dataset.done_property_id
</script>

<template>
  <div class="mx-auto flex w-full max-w-[760px] flex-col" :data-testid="`cross-${kind}`">
    <header class="mb-4 flex items-center gap-2.5">
      <component :is="icon" :size="24" />
      <h1 class="text-[calc(var(--type)*1.375)] leading-[1.3] font-semibold tracking-[-0.02em]">
        {{ title }}
      </h1>
      <span class="ui-meta pt-1 first-letter:uppercase">{{ subtitle }}</span>
    </header>
    <EmptyState v-if="!groups.length" :icon="icon" :text="$t(`cross.${kind}Empty`)" />
    <section
      v-for="group in groups"
      :key="group.key"
      class="mb-[18px]"
      :data-testid="`cross-group-${group.key}`"
    >
      <h2
        class="sticky top-[calc(64px+env(safe-area-inset-top))] z-[2] flex h-10 items-center gap-2 border-b border-line bg-bg px-2 text-meta font-medium tracking-[0.06em] uppercase first-letter:uppercase"
        :class="group.danger ? 'text-danger' : 'text-muted'"
      >
        <DatasetIcon
          v-if="group.dataset"
          :icon="group.dataset.icon"
          :color="group.dataset.color"
          :size="14"
        />
        <span>{{ group.label }}</span>
        <span class="tracking-normal tabular-nums">{{ group.items.length }}</span>
      </h2>
      <div
        v-for="entry in group.items"
        :key="entry.item.id"
        class="flex min-h-11 items-center gap-3 border-b border-line py-1.5 ps-2 pe-1 pointer-coarse:min-h-13"
        :data-item="entry.item.id"
        :data-title="entry.item.title"
      >
        <UiCheckbox
          v-if="checkable(entry)"
          class="ui-hit shrink-0"
          :model-value="false"
          :aria-label="$t('items.done')"
          @update:model-value="(value) => setDone(entry.item, value === true)"
        />
        <button
          type="button"
          class="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-1 text-start"
          @click="open(entry)"
        >
          <span class="min-w-0" :class="!entry.item.title && 'text-faint'">
            {{ entry.item.title || $t('items.untitled') }}
          </span>
          <span class="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <ValueView
              v-if="entry.due"
              :property="entry.due"
              :item="entry.item"
              :options="new Map()"
              due
              :today="today"
            />
            <span class="inline-flex items-center gap-[5px] text-meta text-muted">
              <DatasetIcon :icon="entry.dataset.icon" :color="entry.dataset.color" :size="13" />
              {{ entry.dataset.name }}
              <template v-if="entry.parent !== undefined">
                · {{ entry.parent || $t('items.untitled') }}</template
              >
            </span>
          </span>
        </button>
        <button
          type="button"
          class="ui-hit grid size-8 shrink-0 cursor-pointer place-items-center"
          :class="entry.item.starred ? 'text-ink' : 'text-faint'"
          :aria-label="$t('items.star')"
          :aria-pressed="entry.item.starred"
          @click="update('item', entry.item.id, { starred: !entry.item.starred })"
        >
          <Star :size="16" :class="entry.item.starred && 'fill-current'" />
        </button>
      </div>
    </section>
  </div>
</template>
