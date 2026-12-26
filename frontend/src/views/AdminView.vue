<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import TabbedPage from '@/components/TabbedPage.vue'

const { t } = useI18n()
const tabs = computed(() => [
  { path: 'users', label: t('admin.users.title') },
  { path: 'sign-in', label: t('admin.signIn.title') },
  { path: 'limits', label: t('admin.limits.title') },
  { path: 'email', label: t('admin.smtp.title') },
  { path: 'instance', label: t('admin.status.title') },
])
</script>

<template>
  <TabbedPage :title="$t('admin.title')" base="/admin" :tabs="tabs" testid="admin" />
</template>
