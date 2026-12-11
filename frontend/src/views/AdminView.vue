<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'reka-ui'
import { ArrowLeft, Check, Copy, EllipsisVertical, X } from '@lucide/vue'
import { api, call, type AdminUser, type CreatedLink, type PendingInvite } from '@/api/client'
import type { components } from '@/api/schema'
import { useSubmit } from '@/composables/useSubmit'
import { formatBytes } from '@/format'
import { useEdgeBack } from '@/composables/useEdgeBack'
import { goBack } from '@/router'
import { useConfirmStore } from '@/stores/confirm'
import { useInstanceStore } from '@/stores/instance'
import { useSessionStore } from '@/stores/session'
import { useSnackbarStore } from '@/stores/snackbar'
import { iconButton, menuItem, menuPanel } from '@/components/ui/menu'
import CaptchaFrame from '@/components/CaptchaFrame.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiField from '@/components/ui/UiField.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiNotice from '@/components/ui/UiNotice.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'

const i18n = useI18n()
const session = useSessionStore()
const confirm = useConfirmStore()
const snackbar = useSnackbarStore()
const instance = useInstanceStore()
const users = ref<AdminUser[]>([])
const status = ref<components['schemas']['InstanceStatus'] | null>(null)
const resetLink = ref<{ user: AdminUser; link: CreatedLink } | null>(null)
const userAction = useSubmit()
const defaultLimitMb = ref('')
const limitEdit = ref<{
  user: AdminUser
  mode: 'default' | 'unlimited' | 'custom'
  mb: string
} | null>(null)
const MB = 1_000_000

function mbText(bytes: number | null): string {
  return bytes === null ? '' : String(Math.round((bytes / MB) * 1000) / 1000)
}
const invites = ref<PendingInvite[]>([])
const registration = ref(false)
const webBlocks = ref(true)
const inviteEmail = ref('')
const link = ref<CreatedLink | null>(null)
const copied = ref(false)
const load = useSubmit()
const create = useSubmit()
const toggle = useSubmit()
const webToggle = useSubmit()

type InstanceSettings = components['schemas']['InstanceSettings']
const LIMITS = {
  trash_retention_days: { min: 0, max: 3650 },
  max_image_mb: { min: 1, max: 100 },
  max_file_mb: { min: 1, max: 500 },
  session_days: { min: 1, max: 3650 },
} as const
type LimitKey = keyof typeof LIMITS
const limitKeys = Object.keys(LIMITS) as LimitKey[]
const limits = ref<Record<LimitKey, string>>({
  trash_retention_days: '',
  max_image_mb: '',
  max_file_mb: '',
  session_days: '',
})
const fileTypes = ref('')
const fileTypesError = ref('')
const savedRetention = ref(0)
const limitErrors = ref<Partial<Record<LimitKey, string>>>({})
const limitsSave = useSubmit()

function showLimits(s: InstanceSettings): void {
  limits.value = {
    trash_retention_days: String(s.trash_retention_days),
    max_image_mb: String(s.max_image_mb),
    max_file_mb: String(s.max_file_mb),
    session_days: String(s.session_days),
  }
  fileTypes.value = s.file_types.join(', ')
  savedRetention.value = s.trash_retention_days
}

type CaptchaSettings = components['schemas']['CaptchaSettings']
type CaptchaPlacement = CaptchaSettings['placement']
const CAPTCHA_PROVIDERS = ['none', 'recaptcha', 'turnstile', 'hcaptcha', 'altcha'] as const
const HOSTED_CAPTCHAS = ['recaptcha', 'turnstile', 'hcaptcha'] as const
type HostedCaptcha = (typeof HOSTED_CAPTCHAS)[number]
const savedCaptcha = ref<CaptchaSettings | null>(null)
const captchaForm = ref<{
  provider: CaptchaSettings['provider']
  placement: CaptchaPlacement
  siteKey: string
  secretKey: string
}>({ provider: 'none', placement: 'both', siteKey: '', secretKey: '' })
const captchaTestToken = ref<string | null>(null)
const captchaTestFrame = useTemplateRef<{ reset: () => void }>('captchaTestFrame')
const captchaSave = useSubmit()
const placements = computed(() =>
  (['login', 'registration', 'both'] as const).map((value) => ({
    value,
    label: i18n.t(`admin.captcha.placements.${value}`),
  })),
)
const hostedCaptcha = computed(() =>
  HOSTED_CAPTCHAS.find(
    (provider): provider is HostedCaptcha => provider === captchaForm.value.provider,
  ),
)
const captchaHosted = computed(() => hostedCaptcha.value !== undefined)
// New keys must prove themselves before they apply, or a typo would lock everyone out.
const captchaNeedsTest = computed(() => {
  const saved = savedCaptcha.value
  const form = captchaForm.value
  return (
    captchaHosted.value &&
    (form.provider !== saved?.provider ||
      form.siteKey.trim() !== saved.site_key ||
      form.secretKey.trim() !== '')
  )
})
// The test widget reloads with every change, so it waits until typing pauses. Provider and key
// change together, or a new provider would briefly get the old provider's key.
const testWidget = ref<{ provider: HostedCaptcha; siteKey: string } | null>(null)
let testWidgetTimer: ReturnType<typeof setTimeout> | undefined
watch([hostedCaptcha, () => captchaForm.value.siteKey.trim()], ([provider, siteKey]) => {
  clearTimeout(testWidgetTimer)
  testWidget.value = null
  captchaTestToken.value = null
  if (provider && siteKey) {
    testWidgetTimer = setTimeout(() => (testWidget.value = { provider, siteKey }), 600)
  }
})

function showCaptcha(settings: CaptchaSettings): void {
  savedCaptcha.value = settings
  captchaForm.value = {
    provider: settings.provider,
    placement: settings.placement,
    siteKey: settings.site_key,
    secretKey: '',
  }
  captchaTestToken.value = null
}

async function saveCaptcha(): Promise<void> {
  const form = captchaForm.value
  const body = {
    provider: form.provider,
    placement: form.placement,
    site_key: form.siteKey,
    secret_key: form.secretKey,
    token: captchaNeedsTest.value ? captchaTestToken.value : null,
  }
  const ok = await captchaSave.run(async () => {
    showCaptcha(await call(() => api.PUT('/api/v1/admin/captcha', { body })))
    await instance.load()
  })
  if (ok) snackbar.show(i18n.t('common.saved'))
  else captchaTestFrame.value?.reset()
}

// The mail server (SPEC 10), as in K-Calendar.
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

async function refresh(): Promise<void> {
  await load.run(async () => {
    const [u, i, s, st, c, m] = await Promise.all([
      call(() => api.GET('/api/v1/admin/users')),
      call(() => api.GET('/api/v1/admin/invites')),
      call(() => api.GET('/api/v1/admin/settings')),
      call(() => api.GET('/api/v1/admin/status')),
      call(() => api.GET('/api/v1/admin/captcha')),
      call(() => api.GET('/api/v1/admin/smtp')),
    ])
    showCaptcha(c)
    showSmtp(m)
    users.value = u
    invites.value = i
    registration.value = s.registration_enabled
    webBlocks.value = s.web_blocks_enabled
    defaultLimitMb.value = mbText(s.default_storage_limit_bytes)
    showLimits(s)
    status.value = st
  })
}

async function createInvite(): Promise<void> {
  copied.value = false
  await create.run(async () => {
    link.value = await call(() =>
      api.POST('/api/v1/admin/invites', { body: { email: inviteEmail.value.trim() || null } }),
    )
    inviteEmail.value = ''
    invites.value = await call(() => api.GET('/api/v1/admin/invites'))
  })
}

async function copyLink(): Promise<void> {
  if (!link.value) return
  try {
    await navigator.clipboard.writeText(link.value.url)
    copied.value = true
  } catch {
    document.querySelector<HTMLInputElement>('#invite-link')?.select()
  }
}

async function revoke(invite: PendingInvite): Promise<void> {
  await load.run(async () => {
    await call(() =>
      api.DELETE('/api/v1/admin/invites/{invite_id}', {
        params: { path: { invite_id: invite.id } },
      }),
    )
    invites.value = invites.value.filter((i) => i.id !== invite.id)
  })
}

async function setWebBlocks(value: boolean): Promise<void> {
  await webToggle.run(async () => {
    const result = await call(() =>
      api.PATCH('/api/v1/admin/settings', { body: { web_blocks_enabled: value } }),
    )
    webBlocks.value = result.web_blocks_enabled
    await instance.load()
  })
  if (!webToggle.error.value) snackbar.show(i18n.t('common.saved'))
}

async function setRegistration(value: boolean): Promise<void> {
  await toggle.run(async () => {
    const result = await call(() =>
      api.PATCH('/api/v1/admin/settings', { body: { registration_enabled: value } }),
    )
    registration.value = result.registration_enabled
  })
  if (!toggle.error.value) snackbar.show(i18n.t('common.saved'))
}

// The server enforces both guards (SPEC 7); the menu only reflects them.
const activeAdmins = computed(() => users.value.filter((u) => u.is_admin && u.is_active).length)
function isSelf(user: AdminUser): boolean {
  return user.id === session.user?.id
}
function lastAdmin(user: AdminUser): boolean {
  return user.is_admin && user.is_active && activeAdmins.value <= 1
}

async function updateUser(
  user: AdminUser,
  body: components['schemas']['AdminUserUpdate'],
): Promise<void> {
  await userAction.run(async () => {
    await call(() =>
      api.PATCH('/api/v1/admin/users/{user_id}', { params: { path: { user_id: user.id } }, body }),
    )
    users.value = await call(() => api.GET('/api/v1/admin/users'))
  })
  if (!userAction.error.value) snackbar.show(i18n.t('common.saved'))
}

function editLimit(user: AdminUser): void {
  const limit = user.storage_limit
  limitEdit.value =
    typeof limit === 'number'
      ? { user, mode: 'custom', mb: mbText(limit) }
      : { user, mode: limit, mb: '' }
}

async function saveLimit(): Promise<void> {
  const edit = limitEdit.value
  if (!edit) return
  const limit =
    edit.mode === 'custom' ? Math.round(Number(edit.mb.replace(',', '.')) * MB) : edit.mode
  if (typeof limit === 'number' && (!Number.isFinite(limit) || limit < 0)) return
  await updateUser(edit.user, { storage_limit: limit })
  if (!userAction.error.value) limitEdit.value = null
}

async function saveDefaultLimit(): Promise<void> {
  const text = defaultLimitMb.value.trim().replace(',', '.')
  const bytes = text ? Math.round(Number(text) * MB) : null
  if (bytes !== null && (!Number.isFinite(bytes) || bytes < 0)) return
  await toggle.run(async () => {
    const result = await call(() =>
      api.PATCH('/api/v1/admin/settings', { body: { default_storage_limit_bytes: bytes } }),
    )
    defaultLimitMb.value = mbText(result.default_storage_limit_bytes)
    users.value = await call(() => api.GET('/api/v1/admin/users'))
  })
  if (!toggle.error.value) snackbar.show(i18n.t('common.saved'))
}

async function saveLimits(): Promise<void> {
  const body = {} as Record<LimitKey, number>
  limitErrors.value = {}
  for (const key of limitKeys) {
    const value = Number(limits.value[key].trim())
    const { min, max } = LIMITS[key]
    if (!limits.value[key].trim() || !Number.isInteger(value) || value < min || value > max)
      limitErrors.value[key] = i18n.t('admin.limits.range', { min, max })
    body[key] = value
  }
  // Typed as a list such as "pdf, .docx ZIP"; sent without dots, in lower case.
  const file_types = fileTypes.value
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((e) => e.replace(/^\./, ''))
    .filter(Boolean)
  fileTypesError.value = file_types.every((e) => /^[a-z0-9]{1,16}$/.test(e))
    ? ''
    : i18n.t('admin.limits.file_types.invalid')
  if (Object.keys(limitErrors.value).length || fileTypesError.value) return
  const retention = body.trash_retention_days
  // Trashed things past the new period are purged within the hour, with no way back.
  if (retention > 0 && (savedRetention.value === 0 || retention < savedRetention.value)) {
    const sure = await confirm.ask({
      title: i18n.t('admin.limits.shortenTitle'),
      message: i18n.t('admin.limits.shortenMessage', { days: retention }, retention),
      confirmLabel: i18n.t('admin.limits.shortenConfirm'),
      danger: true,
    })
    if (!sure) return
  }
  await limitsSave.run(async () => {
    showLimits(
      await call(() => api.PATCH('/api/v1/admin/settings', { body: { ...body, file_types } })),
    )
    await instance.load()
  })
  if (!limitsSave.error.value) snackbar.show(i18n.t('common.saved'))
}

async function createResetLink(user: AdminUser): Promise<void> {
  copied.value = false
  await userAction.run(async () => {
    const created = await call(() =>
      api.POST('/api/v1/admin/users/{user_id}/reset-link', {
        params: { path: { user_id: user.id } },
      }),
    )
    resetLink.value = { user, link: created }
  })
}

async function resetTotp(user: AdminUser): Promise<void> {
  const sure = await confirm.ask({
    title: i18n.t('admin.users.resetTotpTitle', { name: user.display_name }),
    message: i18n.t('admin.users.resetTotpMessage'),
    confirmLabel: i18n.t('admin.users.resetTotp'),
  })
  if (!sure) return
  await userAction.run(async () => {
    await call(() =>
      api.DELETE('/api/v1/admin/users/{user_id}/totp', { params: { path: { user_id: user.id } } }),
    )
    users.value = await call(() => api.GET('/api/v1/admin/users'))
  })
}

async function deleteUser(user: AdminUser): Promise<void> {
  const sure = await confirm.ask({
    title: i18n.t('admin.users.deleteTitle', { name: user.display_name }),
    message: i18n.t('admin.users.deleteMessage'),
    confirmLabel: i18n.t('admin.users.delete'),
    danger: true,
  })
  if (!sure) return
  await userAction.run(async () => {
    await call(() =>
      api.DELETE('/api/v1/admin/users/{user_id}', { params: { path: { user_id: user.id } } }),
    )
    users.value = users.value.filter((u) => u.id !== user.id)
  })
}

async function copyResetLink(): Promise<void> {
  if (!resetLink.value) return
  await navigator.clipboard.writeText(resetLink.value.link.url)
  copied.value = true
}

function formatDate(ms: number): string {
  return i18n.d(new Date(ms), 'dateTime')
}

useEdgeBack(
  () => true,
  () => void goBack('/'),
)

onMounted(refresh)
</script>

<template>
  <main
    class="mx-auto flex w-full max-w-[600px] flex-col gap-10 px-4 pt-[calc(24px+env(safe-area-inset-top))] pb-6 sm:pt-[calc(40px+env(safe-area-inset-top))] sm:pb-10"
  >
    <header class="flex items-center gap-3">
      <button
        type="button"
        class="ui-icon-button"
        :aria-label="$t('common.back')"
        :title="$t('common.back')"
        data-testid="page-back"
        @click="goBack('/')"
      >
        <ArrowLeft />
      </button>
      <h1 class="text-xl leading-tight">{{ $t('admin.title') }}</h1>
    </header>

    <UiNotice v-if="load.error.value" tone="error">{{ load.error.value }}</UiNotice>

    <section class="flex flex-col gap-4">
      <h2 class="ui-section-title">{{ $t('admin.invite.title') }}</h2>
      <p class="text-muted">{{ $t('admin.invite.description') }}</p>
      <form @submit.prevent="createInvite">
        <UiField :label="$t('admin.invite.email')" for="invite-email">
          <div class="ui-input-row">
            <UiInput id="invite-email" v-model="inviteEmail" type="email" autocomplete="off" />
            <UiButton type="submit" variant="primary" :loading="create.pending.value">
              {{ $t('admin.invite.create') }}
            </UiButton>
          </div>
        </UiField>
      </form>
      <UiNotice v-if="create.error.value" tone="error">{{ create.error.value }}</UiNotice>
      <div v-if="link" class="flex flex-col gap-2">
        <div class="ui-input-row">
          <UiInput id="invite-link" :model-value="link.url" readonly />
          <UiButton :aria-label="$t('admin.invite.copy')" icon-only @click="copyLink">
            <Check v-if="copied" class="text-success" />
            <Copy v-else />
          </UiButton>
        </div>
        <p class="ui-meta">
          {{ $t('admin.invite.once', { date: formatDate(link.expires_at) }) }}
        </p>
        <p v-if="link.emailed" class="text-label text-success">{{ $t('admin.invite.emailed') }}</p>
      </div>
      <ul v-if="invites.length" class="border border-line">
        <li
          v-for="invite in invites"
          :key="invite.id"
          class="flex items-center gap-3 px-3 py-2 not-first:border-t not-first:border-line"
        >
          <span class="min-w-0 flex-1 truncate">{{
            invite.email ?? $t('admin.invite.anyone')
          }}</span>
          <span class="ui-meta">
            {{ $t('admin.invite.expires', { date: formatDate(invite.expires_at) }) }}
          </span>
          <UiButton
            variant="ghost"
            size="sm"
            icon-only
            :aria-label="$t('admin.invite.revoke')"
            @click="revoke(invite)"
          >
            <X :size="16" />
          </UiButton>
        </li>
      </ul>
    </section>

    <section class="flex flex-col gap-4">
      <h2 class="ui-section-title">{{ $t('admin.users.title') }}</h2>
      <ul class="border border-line">
        <li
          v-for="user in users"
          :key="user.id"
          class="flex items-center gap-3 px-3 py-2.5 not-first:border-t not-first:border-line"
        >
          <div class="flex min-w-0 flex-1 flex-col">
            <span class="truncate font-medium">{{ user.display_name }}</span>
            <span class="truncate text-label text-muted">{{ user.email }}</span>
            <span class="ui-meta" data-testid="user-storage">
              {{ formatBytes(user.storage_used_bytes) }} /
              {{
                user.storage_limit_bytes === null
                  ? $t('admin.storage.unlimited')
                  : formatBytes(user.storage_limit_bytes)
              }}
            </span>
          </div>
          <span v-if="user.is_admin" class="ui-badge">
            {{ $t('admin.users.admin') }}
          </span>
          <span v-if="!user.is_active" class="ui-badge ui-badge--error">
            {{ $t('admin.users.inactive') }}
          </span>
          <span v-if="user.totp_enabled" class="ui-badge"> 2FA </span>
          <DropdownMenuRoot :modal="false">
            <DropdownMenuTrigger
              :class="iconButton"
              :aria-label="$t('admin.users.actions', { name: user.display_name })"
              data-testid="user-actions"
            >
              <EllipsisVertical :size="18" />
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent :class="menuPanel" align="end" :side-offset="4">
                <DropdownMenuItem
                  :class="menuItem"
                  :disabled="!user.is_active"
                  @select="createResetLink(user)"
                >
                  {{ $t('admin.users.resetLink') }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="user.totp_enabled"
                  :class="menuItem"
                  @select="resetTotp(user)"
                >
                  {{ $t('admin.users.resetTotp') }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  :class="menuItem"
                  :disabled="user.is_admin"
                  @select="editLimit(user)"
                >
                  {{ $t('admin.storage.edit') }}
                </DropdownMenuItem>
                <DropdownMenuSeparator class="ui-menu-separator" />
                <DropdownMenuItem
                  :class="menuItem"
                  :disabled="user.is_admin && (isSelf(user) || lastAdmin(user))"
                  @select="updateUser(user, { is_admin: !user.is_admin })"
                >
                  {{ $t(user.is_admin ? 'admin.users.revokeAdmin' : 'admin.users.makeAdmin') }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  :class="menuItem"
                  :disabled="user.is_active && (isSelf(user) || lastAdmin(user))"
                  @select="updateUser(user, { is_active: !user.is_active })"
                >
                  {{ $t(user.is_active ? 'admin.users.deactivate' : 'admin.users.reactivate') }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  :class="[menuItem, 'text-danger']"
                  :disabled="isSelf(user) || lastAdmin(user)"
                  @select="deleteUser(user)"
                >
                  {{ $t('admin.users.delete') }}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
        </li>
      </ul>
      <UiNotice v-if="userAction.error.value" tone="error">{{ userAction.error.value }}</UiNotice>
      <form v-if="limitEdit" class="ui-box" data-testid="limit-editor" @submit.prevent="saveLimit">
        <p class="font-medium">
          {{ $t('admin.storage.for', { name: limitEdit.user.display_name }) }}
        </p>
        <label
          v-for="mode in ['default', 'unlimited', 'custom'] as const"
          :key="mode"
          class="flex cursor-pointer items-center gap-2"
        >
          <input v-model="limitEdit.mode" type="radio" :value="mode" class="ui-radio" />
          {{ $t(`admin.storage.${mode}`) }}
        </label>
        <UiField
          v-if="limitEdit.mode === 'custom'"
          :label="$t('admin.storage.mb')"
          for="limit-mb"
          class="sm:w-48"
        >
          <UiInput id="limit-mb" v-model="limitEdit.mb" inputmode="decimal" />
        </UiField>
        <div class="flex gap-2">
          <UiButton type="submit" variant="primary">{{ $t('common.save') }}</UiButton>
          <UiButton variant="ghost" @click="limitEdit = null">{{ $t('common.cancel') }}</UiButton>
        </div>
      </form>
      <div v-if="resetLink" class="flex flex-col gap-2" data-testid="reset-link">
        <p class="text-muted">
          {{ $t('admin.users.resetLinkFor', { name: resetLink.user.display_name }) }}
        </p>
        <div class="ui-input-row">
          <UiInput :model-value="resetLink.link.url" readonly />
          <UiButton :aria-label="$t('admin.invite.copy')" icon-only @click="copyResetLink">
            <Check v-if="copied" class="text-success" />
            <Copy v-else />
          </UiButton>
        </div>
        <p class="ui-meta">
          {{ $t('admin.users.resetOnce', { date: formatDate(resetLink.link.expires_at) }) }}
        </p>
      </div>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="ui-section-title">{{ $t('admin.registration.title') }}</h2>
      <label class="flex cursor-pointer items-start gap-3">
        <UiCheckbox
          :model-value="registration"
          :disabled="toggle.pending.value"
          class="mt-0.5"
          @update:model-value="setRegistration($event === true)"
        />
        <span class="flex flex-col">
          <span>{{ $t('admin.registration.label') }}</span>
          <span class="text-label text-muted">{{ $t('admin.registration.hint') }}</span>
        </span>
      </label>
      <UiNotice v-if="toggle.error.value" tone="error">{{ toggle.error.value }}</UiNotice>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="ui-section-title">{{ $t('admin.webBlocks.title') }}</h2>
      <label class="flex cursor-pointer items-start gap-3">
        <UiCheckbox
          :model-value="webBlocks"
          :disabled="webToggle.pending.value"
          class="mt-0.5"
          data-testid="web-blocks-toggle"
          @update:model-value="setWebBlocks($event === true)"
        />
        <span class="flex flex-col">
          <span>{{ $t('admin.webBlocks.label') }}</span>
          <span class="text-label text-muted">{{ $t('admin.webBlocks.hint') }}</span>
        </span>
      </label>
      <UiNotice v-if="webToggle.error.value" tone="error">{{ webToggle.error.value }}</UiNotice>
    </section>

    <section class="flex flex-col gap-3" data-testid="captcha-settings">
      <h2 class="ui-section-title">{{ $t('admin.captcha.title') }}</h2>
      <p class="text-muted">{{ $t('admin.captcha.description') }}</p>
      <form
        v-if="savedCaptcha"
        class="flex flex-col gap-4"
        novalidate
        @submit.prevent="saveCaptcha"
      >
        <UiField
          :label="$t('admin.captcha.provider')"
          for="captcha-provider"
          :hint="$t(`admin.captcha.hints.${captchaForm.provider}`)"
        >
          <select id="captcha-provider" v-model="captchaForm.provider" class="ui-select">
            <option v-for="provider in CAPTCHA_PROVIDERS" :key="provider" :value="provider">
              {{ $t(`admin.captcha.providers.${provider}`) }}
            </option>
          </select>
        </UiField>
        <template v-if="captchaForm.provider !== 'none'">
          <div class="flex flex-col gap-2">
            <span class="ui-label">{{ $t('admin.captcha.placement') }}</span>
            <UiSegmented
              v-model="captchaForm.placement"
              :options="placements"
              :label="$t('admin.captcha.placement')"
              class="self-start"
            />
          </div>
          <template v-if="captchaHosted">
            <UiField :label="$t('admin.captcha.siteKey')" for="captcha-site-key">
              <UiInput
                id="captcha-site-key"
                v-model="captchaForm.siteKey"
                autocomplete="off"
                spellcheck="false"
              />
            </UiField>
            <UiField
              :label="$t('admin.captcha.secretKey')"
              for="captcha-secret-key"
              :hint="
                savedCaptcha?.secret_key_set && captchaForm.provider === savedCaptcha.provider
                  ? $t('admin.captcha.secretKeyKept')
                  : undefined
              "
            >
              <UiInput
                id="captcha-secret-key"
                v-model="captchaForm.secretKey"
                type="password"
                autocomplete="off"
              />
            </UiField>
            <div v-if="captchaNeedsTest && testWidget" class="flex flex-col gap-2">
              <span class="ui-label">{{ $t('admin.captcha.test') }}</span>
              <CaptchaFrame
                ref="captchaTestFrame"
                v-model="captchaTestToken"
                :provider="testWidget.provider"
                :site-key="testWidget.siteKey"
              />
            </div>
          </template>
        </template>
        <UiNotice v-if="captchaSave.error.value" tone="error">
          {{ captchaSave.error.value }}
        </UiNotice>
        <UiButton type="submit" class="self-start" :loading="captchaSave.pending.value">
          {{ $t('common.save') }}
        </UiButton>
      </form>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="ui-section-title">{{ $t('admin.storage.title') }}</h2>
      <form @submit.prevent="saveDefaultLimit">
        <UiField
          :label="$t('admin.storage.defaultLabel')"
          for="default-limit"
          :hint="$t('admin.storage.defaultHint')"
          class="sm:w-80"
        >
          <div class="ui-input-row">
            <UiInput id="default-limit" v-model="defaultLimitMb" inputmode="decimal" />
            <UiButton type="submit">{{ $t('common.save') }}</UiButton>
          </div>
        </UiField>
      </form>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="ui-section-title">{{ $t('admin.limits.title') }}</h2>
      <form class="flex flex-col gap-4 sm:w-80" novalidate @submit.prevent="saveLimits">
        <template v-for="key in limitKeys" :key="key">
          <UiField
            :label="$t(`admin.limits.${key}.label`)"
            :for="`limit-${key}`"
            :hint="$t(`admin.limits.${key}.hint`)"
            :error="limitErrors[key]"
          >
            <UiInput
              :id="`limit-${key}`"
              v-model="limits[key]"
              inputmode="numeric"
              :invalid="!!limitErrors[key]"
            />
          </UiField>
          <UiField
            v-if="key === 'max_file_mb'"
            :label="$t('admin.limits.file_types.label')"
            for="limit-file-types"
            :hint="$t('admin.limits.file_types.hint')"
            :error="fileTypesError"
          >
            <UiInput
              id="limit-file-types"
              v-model="fileTypes"
              multiline
              :invalid="!!fileTypesError"
              data-testid="limit-file-types"
            />
          </UiField>
        </template>
        <UiNotice v-if="limitsSave.error.value" tone="error">{{ limitsSave.error.value }}</UiNotice>
        <UiButton type="submit" class="self-start" :disabled="limitsSave.pending.value">
          {{ $t('common.save') }}
        </UiButton>
      </form>
    </section>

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
  </main>
</template>
