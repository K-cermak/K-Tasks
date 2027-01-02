<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import type { CrossKind } from '@/composables/useCross'
import { useToday } from '@/composables/useDataset'
import { useTitle } from '@/composables/useTitle'
import { screens } from '@/screens'
import CrossList from '@/components/cross/CrossList.vue'

/** Today, Upcoming and Starred (SPEC 12) as screens of their own. */
const route = useRoute()
const { t, locale } = useI18n()
const kind = computed(() => String(route.name) as CrossKind)
const today = useToday()

const title = computed(() => t(screens[kind.value]!.title))
useTitle(title)
const subtitle = computed(() => {
  if (kind.value !== 'today') return ''
  const [y, m, d] = today.value.split('-').map(Number) as [number, number, number]
  return new Intl.DateTimeFormat(locale.value, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)))
})
</script>

<template>
  <div class="mx-auto flex w-full max-w-[760px] flex-col" :data-testid="`cross-${kind}`">
    <header class="mb-4 flex items-center gap-2.5">
      <component :is="screens[kind]!.icon" :size="24" />
      <!-- On a phone the top bar already shows the name. -->
      <h1
        class="text-[calc(var(--type)*1.375)] leading-[1.3] font-semibold tracking-[-0.02em] max-sm:sr-only"
      >
        {{ title }}
      </h1>
      <span v-if="subtitle" class="ui-meta pt-1 first-letter:uppercase">{{ subtitle }}</span>
    </header>
    <CrossList :kind="kind" />
  </div>
</template>
