<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Archive, ArchiveRestore } from '@lucide/vue'
import { useTitle } from '@/composables/useTitle'
import { update } from '@/db/repo'
import { useLibraryStore } from '@/stores/library'
import EmptyState from '@/components/EmptyState.vue'
import { iconButton } from '@/components/ui/menu'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'

/** Archived datasets and pages, each with Unarchive (SPEC 12). */
const { t } = useI18n()
useTitle(() => t('nav.archive'))
const library = useLibraryStore()
const archived = computed(() => library.datasets.filter((d) => d.archived))
const pages = computed(() => library.pages.filter((p) => p.archived))
</script>

<template>
  <div class="mx-auto flex w-full max-w-[760px] flex-col gap-4" data-testid="archive">
    <h1 class="text-[calc(var(--type)*1.375)] font-semibold tracking-[-0.02em] max-sm:sr-only">
      {{ $t('nav.archive') }}
    </h1>
    <EmptyState
      v-if="!archived.length && !pages.length"
      :icon="Archive"
      :text="$t('archive.nothing')"
    />
    <ul v-else class="border-t border-line">
      <li
        v-for="page in pages"
        :key="page.id"
        class="flex min-h-11 items-center gap-3 border-b border-line ps-2"
      >
        <RouterLink
          :to="{ name: 'page', params: { id: page.id } }"
          class="flex min-w-0 flex-1 items-center gap-3"
        >
          <DatasetIcon
            :icon="page.icon"
            :color="page.color"
            fallback="layout-dashboard"
            :size="16"
          />
          <span class="truncate">{{ page.name }}</span>
        </RouterLink>
        <button
          type="button"
          :class="iconButton"
          :aria-label="$t('datasets.unarchive')"
          :title="$t('datasets.unarchive')"
          @click="update('page', page.id, { archived: false })"
        >
          <ArchiveRestore :size="16" />
        </button>
      </li>
      <li
        v-for="dataset in archived"
        :key="dataset.id"
        class="flex min-h-11 items-center gap-3 border-b border-line ps-2"
      >
        <RouterLink
          :to="{ name: 'dataset', params: { id: dataset.id } }"
          class="flex min-w-0 flex-1 items-center gap-3"
        >
          <DatasetIcon :icon="dataset.icon" :color="dataset.color" :size="16" />
          <span class="truncate">{{ dataset.name }}</span>
        </RouterLink>
        <button
          type="button"
          :class="iconButton"
          :aria-label="$t('datasets.unarchive')"
          :title="$t('datasets.unarchive')"
          @click="update('dataset', dataset.id, { archived: false })"
        >
          <ArchiveRestore :size="16" />
        </button>
      </li>
    </ul>
  </div>
</template>
