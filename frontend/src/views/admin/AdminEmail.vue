<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { api, call } from '@/api/client'
import type { components } from '@/api/schema'
import { useSubmit } from '@/composables/useSubmit'
import { useInstanceStore } from '@/stores/instance'
import { useSessionStore } from '@/stores/session'
import { useSnackbarStore } from '@/stores/snackbar'
import UiButton from '@/components/ui/UiButton.vue'
import UiField from '@/components/ui/UiField.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiNotice from '@/components/ui/UiNotice.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'

// The mail server (SPEC 10), as in K-Calendar.
const i18n = useI18n()
const session = useSessionStore()
const snackbar = useSnackbarStore()
const instance = useInstanceStore()
const load = useSubmit()

type SmtpSettings = components['schemas']['SmtpSettings']
type SmtpSecurity = SmtpSettings['security']
const SMTP_PORTS: Record<SmtpSecurity, number> = { starttls: 587, ssl: 465, none: 25 }
const smtpSaved = ref<SmtpSettings | null>(null)
const smtpForm = ref<{
  host: string
  port: string
  username: string
  password: string
  fromAddress: string
  security: SmtpSecurity
}>({ host: '', port: '', username: '', password: '', fromAddress: '', security: 'starttls' })
const smtpPortError = ref<string | undefined>()
const smtpSave = useSubmit()
const testMail = useSubmit()
const testMailSent = ref(false)
const smtpSecurities = computed(() =>
  (Object.keys(SMTP_PORTS) as SmtpSecurity[]).map((value) => ({
    value,
    label: i18n.t(`admin.smtp.securities.${value}`),
  })),
)

// The password never comes back from the server, so the field always starts empty.
function showSmtp(settings: SmtpSettings): void {
  smtpSaved.value = settings
  smtpForm.value = {
    host: settings.host,
    port: settings.port === null ? '' : String(settings.port),
    username: settings.username,
    password: '',
    fromAddress: settings.from_address,
    security: settings.security,
  }
}

async function saveSmtp(): Promise<void> {
  const form = smtpForm.value
  const portText = form.port.trim()
  const port = portText ? Number(portText) : null
  smtpPortError.value =
    port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)
      ? i18n.t('admin.limits.range', { min: 1, max: 65535 })
      : undefined
  if (smtpPortError.value) return
  testMailSent.value = false
  const ok = await smtpSave.run(async () => {
    const body = {
      host: form.host,
      port,
      username: form.username,
      password: form.password,
      from_address: form.fromAddress,
      security: form.security,
    }
    showSmtp(await call(() => api.PUT('/api/v1/admin/smtp', { body })))
    // Whether e-mail is on decides what the sign-in page and the profile offer.
    await instance.load()
  })
  if (ok) snackbar.show(i18n.t('common.saved'))
}

async function sendTestMail(): Promise<void> {
  testMailSent.value = false
  testMailSent.value = await testMail.run(() => call(() => api.POST('/api/v1/admin/test-email')))
}

onMounted(() =>
  load.run(async () => {
    showSmtp(await call(() => api.GET('/api/v1/admin/smtp')))
  }),
)
</script>

<template>
  <UiNotice v-if="load.error.value" tone="error">{{ load.error.value }}</UiNotice>

  <section class="flex flex-col gap-3">
    <h2 class="ui-section-title">{{ $t('admin.smtp.title') }}</h2>
    <p class="text-muted">{{ $t('admin.smtp.intro') }}</p>
    <form
      class="flex flex-col gap-4 sm:w-96"
      novalidate
      data-testid="smtp-settings"
      @submit.prevent="saveSmtp"
    >
      <UiField :label="$t('admin.smtp.host')" for="smtp-host" :hint="$t('admin.smtp.hostHint')">
        <UiInput
          id="smtp-host"
          v-model="smtpForm.host"
          placeholder="smtp.example.com"
          autocomplete="off"
          spellcheck="false"
        />
      </UiField>
      <div class="flex flex-col gap-2">
        <span class="ui-label">{{ $t('admin.smtp.security') }}</span>
        <UiSegmented
          v-model="smtpForm.security"
          :options="smtpSecurities"
          :label="$t('admin.smtp.security')"
        />
      </div>
      <UiField
        :label="$t('admin.smtp.port')"
        for="smtp-port"
        :hint="$t('admin.smtp.portHint')"
        :error="smtpPortError"
      >
        <UiInput
          id="smtp-port"
          v-model="smtpForm.port"
          class="w-32!"
          inputmode="numeric"
          :placeholder="String(SMTP_PORTS[smtpForm.security])"
          :invalid="!!smtpPortError"
        />
      </UiField>
      <UiField :label="$t('admin.smtp.username')" for="smtp-username">
        <UiInput
          id="smtp-username"
          v-model="smtpForm.username"
          autocomplete="off"
          spellcheck="false"
        />
      </UiField>
      <UiField
        :label="$t('admin.smtp.password')"
        for="smtp-password"
        :hint="smtpSaved?.password_set ? $t('admin.smtp.passwordKept') : undefined"
      >
        <UiInput
          id="smtp-password"
          v-model="smtpForm.password"
          type="password"
          autocomplete="new-password"
        />
      </UiField>
      <UiField :label="$t('admin.smtp.from')" for="smtp-from">
        <UiInput
          id="smtp-from"
          v-model="smtpForm.fromAddress"
          type="email"
          placeholder="tasks@example.com"
          autocomplete="off"
          spellcheck="false"
        />
      </UiField>
      <UiNotice v-if="smtpSave.error.value" tone="error">{{ smtpSave.error.value }}</UiNotice>
      <UiButton
        type="submit"
        class="self-start"
        :loading="smtpSave.pending.value"
        :disabled="!smtpSaved"
      >
        {{ $t('common.save') }}
      </UiButton>
    </form>
    <div v-if="instance.config?.email_enabled" class="flex flex-col gap-2">
      <UiButton
        class="self-start"
        :loading="testMail.pending.value"
        data-testid="test-mail"
        @click="sendTestMail"
      >
        {{ $t('admin.smtp.testMail') }}
      </UiButton>
      <UiNotice v-if="testMailSent" tone="success">
        {{ $t('admin.smtp.testMailSent', { email: session.user?.email }) }}
      </UiNotice>
      <UiNotice v-if="testMail.error.value" tone="error">{{ testMail.error.value }}</UiNotice>
    </div>
  </section>
</template>
