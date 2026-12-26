<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, call } from '@/api/client'
import type { components } from '@/api/schema'
import { useSubmit } from '@/composables/useSubmit'
import UiNotice from '@/components/ui/UiNotice.vue'

const status = ref<components['schemas']['InstanceStatus'] | null>(null)
const load = useSubmit()

onMounted(() =>
  load.run(async () => {
    status.value = await call(() => api.GET('/api/v1/admin/status'))
  }),
)
</script>

<template>
  <UiNotice v-if="load.error.value" tone="error">{{ load.error.value }}</UiNotice>

  <section v-if="status" class="flex flex-col gap-3" data-testid="instance-status">
    <h2 class="ui-section-title">{{ $t('admin.status.title') }}</h2>
    <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
      <dt class="text-muted">{{ $t('admin.status.version') }}</dt>
      <dd class="ui-numeric">{{ status.version }}</dd>
      <dt class="text-muted">{{ $t('admin.status.users') }}</dt>
      <dd class="ui-numeric">{{ status.user_count }}</dd>
      <dt class="text-muted">{{ $t('admin.status.oidc') }}</dt>
      <dd>{{ $t(status.oidc_enabled ? 'admin.status.yes' : 'admin.status.no') }}</dd>
      <dt class="text-muted">{{ $t('admin.status.passwordLogin') }}</dt>
      <dd>{{ $t(status.password_login_enabled ? 'admin.status.yes' : 'admin.status.no') }}</dd>
      <dt class="text-muted">{{ $t('admin.status.email') }}</dt>
      <dd>{{ $t(status.smtp_configured ? 'admin.status.yes' : 'admin.status.no') }}</dd>
      <dt class="text-muted">{{ $t('admin.status.push') }}</dt>
      <dd>{{ $t(status.push_configured ? 'admin.status.yes' : 'admin.status.no') }}</dd>
    </dl>
  </section>
</template>
