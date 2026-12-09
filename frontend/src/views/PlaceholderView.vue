<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { screens } from '@/screens'
import EmptyState from '@/components/EmptyState.vue'

// shortcut: every screen is empty until datasets and pages exist (milestones 3 to 5).
const route = useRoute()
const screen = computed(() => screens[String(route.name)] ?? screens.today!)
</script>

<template>
  <h1
    class="mx-auto w-full max-w-[960px] text-[calc(var(--type)*1.5)] font-semibold tracking-[-0.02em] max-sm:sr-only"
  >
    {{ $t(screen.title) }}
  </h1>
  <EmptyState :icon="screen.icon" :text="$t('empty.soon')" />
</template>
