<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'reka-ui'
import { Check, Copy, EllipsisVertical, X } from '@lucide/vue'
import { api, call, type AdminUser, type CreatedLink, type PendingInvite } from '@/api/client'
import type { components } from '@/api/schema'
import { useSubmit } from '@/composables/useSubmit'
import { formatBytes } from '@/format'
import { useConfirmStore } from '@/stores/confirm'
import { useInstanceStore } from '@/stores/instance'
import { useSessionStore } from '@/stores/session'
import { useSnackbarStore } from '@/stores/snackbar'
import { iconButton, menuItem, menuPanel } from '@/components/ui/menu'
import UiButton from '@/components/ui/UiButton.vue'
import UiField from '@/components/ui/UiField.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiNotice from '@/components/ui/UiNotice.vue'
import { MB, mbText } from './storage'

const i18n = useI18n()
const session = useSessionStore()
const confirm = useConfirmStore()
const snackbar = useSnackbarStore()
const instance = useInstanceStore()
const users = ref<AdminUser[]>([])
const invites = ref<PendingInvite[]>([])
const resetLink = ref<{ user: AdminUser; link: CreatedLink } | null>(null)
const limitEdit = ref<{
  user: AdminUser
  mode: 'default' | 'unlimited' | 'custom'
  mb: string
} | null>(null)
const inviteEmail = ref('')
const link = ref<CreatedLink | null>(null)
const copied = ref(false)
const load = useSubmit()
const create = useSubmit()
const userAction = useSubmit()

async function refresh(): Promise<void> {
  await load.run(async () => {
    const [u, i] = await Promise.all([
      call(() => api.GET('/api/v1/admin/users')),
      call(() => api.GET('/api/v1/admin/invites')),
    ])
    users.value = u
    invites.value = i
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

onMounted(refresh)
</script>

<template>
  <UiNotice v-if="load.error.value" tone="error">{{ load.error.value }}</UiNotice>

  <section class="flex flex-col gap-4">
    <h2 class="ui-section-title">{{ $t('admin.invite.title') }}</h2>
    <p class="text-muted">
      {{
        $t(
          instance.config?.email_enabled
            ? 'admin.invite.descriptionEmail'
            : 'admin.invite.description',
        )
      }}
    </p>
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
        <span class="min-w-0 flex-1 truncate">{{ invite.email ?? $t('admin.invite.anyone') }}</span>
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

  <section class="flex flex-col gap-4" data-testid="users">
    <h2 class="ui-section-title">{{ $t('admin.users.title') }}</h2>
    <ul class="border border-line">
      <li
        v-for="user in users"
        :key="user.id"
        class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 not-first:border-t not-first:border-line"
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
        <!-- On a phone the badges get a line of their own, so the e-mail keeps the width. -->
        <div
          v-if="user.is_admin || user.totp_enabled || !user.is_active"
          class="order-last flex basis-full flex-wrap gap-1.5 sm:order-none sm:basis-auto"
          data-testid="user-badges"
        >
          <span v-if="user.is_admin" class="ui-badge">
            {{ $t('admin.users.admin') }}
          </span>
          <span v-if="!user.is_active" class="ui-badge ui-badge--error">
            {{ $t('admin.users.inactive') }}
          </span>
          <span v-if="user.totp_enabled" class="ui-badge"> 2FA </span>
        </div>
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
</template>
