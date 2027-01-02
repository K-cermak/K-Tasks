<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import TabbedPage from '@/components/TabbedPage.vue'

const { t } = useI18n()
const tabs = computed(() =>
  (['profile', 'preferences', 'security', 'tokens', 'storage', 'device', 'about'] as const).map(
    (path) => ({
      path,
      label: t(`settings.${path}.title`),
    }),
  ),
)
</script>

<template>
  <TabbedPage :title="$t('settings.title')" base="/settings" :tabs="tabs" testid="settings" />
</template>
