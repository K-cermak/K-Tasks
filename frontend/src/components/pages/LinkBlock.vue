<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { ArrowRight, ExternalLink, Globe, LayoutDashboard } from '@lucide/vue'
import type { LocalBlock } from '@/db/schema'
import { iconFor } from '@/icons'
import { useLibraryStore } from '@/stores/library'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'

/**
 * A tile leading to a page, a dataset or a web address (SPEC 7.5); also a web block while an admin
 * has web blocks turned off (SPEC 7.7).
 */
const props = defineProps<{ block: LocalBlock }>()
const { t } = useI18n()
const library = useLibraryStore()
const target = computed(
  () =>
    (props.block.kind === 'web' ? { url: props.block.url } : (props.block.target ?? {})) as {
      page?: string
      dataset?: string
      url?: string
    },
)
const page = computed(() => library.pages.find((p) => p.id === target.value.page))
const dataset = computed(() => library.datasets.find((d) => d.id === target.value.dataset))
const external = computed(() => !!target.value.url)

const title = computed(
  () =>
    props.block.title ||
    page.value?.name ||
    dataset.value?.name ||
    target.value.url?.replace(/^https?:\/\//, '') ||
    t('pages.missingTarget'),
)
const subtitle = computed(() => {
  if (page.value) return t('pages.kinds.page')
  if (dataset.value) {
    const count = library.open.get(dataset.value.id) ?? 0
    return t('pages.datasetItems', { count }, count)
  }
  return target.value.url ?? ''
})
const to = computed(() =>
  page.value ? `/page/${page.value.id}` : dataset.value ? `/dataset/${dataset.value.id}` : null,
)
// Only the attributes of the element in use: an empty href would hide the one RouterLink renders.
const linkAttrs = computed(() =>
  external.value
    ? { href: target.value.url, target: '_blank', rel: 'noopener noreferrer' }
    : to.value
      ? { to: to.value }
      : {},
)
</script>

<template>
  <component
    :is="external ? 'a' : to ? RouterLink : 'div'"
    v-bind="linkAttrs"
    class="flex min-h-14 w-full items-center gap-3 border border-line px-3.5 py-2.5"
    :class="(external || to) && 'cursor-pointer hover:border-line-hover'"
    data-testid="link-block"
  >
    <DatasetIcon v-if="dataset" :icon="dataset.icon" :color="dataset.color" :size="18" />
    <component
      :is="iconFor(page.icon, 'layout-dashboard')"
      v-else-if="page"
      :size="18"
      class="shrink-0"
    />
    <Globe v-else-if="external" :size="18" class="shrink-0" />
    <LayoutDashboard v-else :size="18" class="shrink-0 text-faint" />
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="truncate font-medium">{{ title }}</span>
      <span class="ui-meta truncate">{{ subtitle }}</span>
    </span>
    <ExternalLink v-if="external" :size="16" class="shrink-0 text-muted" />
    <ArrowRight v-else :size="16" class="shrink-0 text-muted" />
  </component>
</template>
