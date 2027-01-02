<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { applyLocale } from '@/i18n'
import { localeLabel, locales } from '@/locales'
import type { components } from '@/api/schema'
import { useInstanceStore } from '@/stores/instance'
import { useSessionStore } from '@/stores/session'
import { useSnackbarStore } from '@/stores/snackbar'
import ThemeSwitch from '@/components/ThemeSwitch.vue'
import TimezoneSelect from '@/components/TimezoneSelect.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiField from '@/components/ui/UiField.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'

type ProfileUpdate = components['schemas']['ProfileUpdate']

const { t } = useI18n()
const session = useSessionStore()
const instance = useInstanceStore()
const snackbar = useSnackbarStore()
const name = ref(session.user?.display_name ?? '')

const languages = [...locales]
  .sort((a, b) => a.english.localeCompare(b.english, 'en'))
  .map((locale) => ({ value: locale.code, label: localeLabel(locale) }))

const weekStarts = computed(() =>
  (['monday', 'sunday'] as const).map((value) => ({
    value,
    label: t(`settings.profile.${value}`),
  })),
)

const startScreens = computed(() => [
  { value: 'last', label: t('settings.profile.startLast') },
  { value: 'home', label: t('pages.home') },
  { value: 'today', label: t('nav.today') },
  { value: 'upcoming', label: t('nav.upcoming') },
  { value: 'starred', label: t('nav.starred') },
])

const SCREENS = ['today', 'upcoming', 'starred'] as const
type Screen = (typeof SCREENS)[number]
const hidden = computed<Screen[]>(() => session.user?.hidden_screens ?? [])
function showScreen(screen: Screen, shown: boolean): void {
  const others = hidden.value.filter((name) => name !== screen)
  void update({ hidden_screens: shown ? others : [...others, screen] })
}

const timeFormats = computed(() => [
  { value: '24h' as const, label: t('settings.profile.hours24') },
  { value: '12h' as const, label: t('settings.profile.hours12') },
])

// Applied at once and kept on this device until the server has it, so it counts as saved offline too.
async function update(patch: ProfileUpdate): Promise<void> {
  await session.updateProfile(patch)
  // Otherwise the confirmation comes in the old language while the new one is still loading.
  if (patch.locale) await applyLocale(patch.locale)
  snackbar.show(t('common.saved'))
}

async function saveName(): Promise<void> {
  const trimmed = name.value.trim()
  if (trimmed) await update({ display_name: trimmed })
}
</script>

<template>
  <section class="flex flex-col gap-5">
    <h2 class="ui-section-title">{{ $t('settings.profile.title') }}</h2>
    <form @submit.prevent="saveName">
      <UiField :label="$t('account.displayName')" for="profile-name">
        <div class="ui-input-row">
          <UiInput id="profile-name" v-model="name" maxlength="100" autocomplete="name" />
          <UiButton
            type="submit"
            :disabled="!name.trim() || name.trim() === session.user?.display_name"
          >
            {{ $t('common.save') }}
          </UiButton>
        </div>
      </UiField>
    </form>
    <UiField :label="$t('account.email')" for="profile-email">
      <UiInput id="profile-email" :model-value="session.user?.email" disabled />
    </UiField>
    <UiField
      :label="$t('settings.profile.timezone')"
      for="profile-timezone"
      :hint="$t('settings.profile.timezoneHint')"
    >
      <TimezoneSelect
        id="profile-timezone"
        :model-value="session.user?.timezone ?? 'UTC'"
        @update:model-value="
          (zone) => zone !== session.user?.timezone && update({ timezone: zone })
        "
      />
    </UiField>
    <UiField :label="$t('settings.profile.language')" for="profile-language">
      <select
        id="profile-language"
        class="ui-select"
        :value="session.user?.locale ?? 'system'"
        @change="update({ locale: ($event.target as HTMLSelectElement).value })"
      >
        <option value="system">{{ $t('settings.profile.languageSystem') }}</option>
        <option v-for="{ value, label } in languages" :key="value" :value="value">
          {{ label }}
        </option>
      </select>
    </UiField>
    <UiField :label="$t('settings.profile.startScreen')" for="profile-start">
      <select
        id="profile-start"
        class="ui-select"
        data-testid="start-screen"
        :value="session.user?.start_screen ?? 'last'"
        @change="
          update({
            start_screen: ($event.target as HTMLSelectElement)
              .value as ProfileUpdate['start_screen'],
          })
        "
      >
        <option v-for="{ value, label } in startScreens" :key="value" :value="value">
          {{ label }}
        </option>
      </select>
    </UiField>
    <div class="flex flex-col gap-2" role="group" :aria-label="$t('settings.profile.shownScreens')">
      <span class="ui-label">{{ $t('settings.profile.shownScreens') }}</span>
      <label
        v-for="screen in SCREENS"
        :key="screen"
        class="flex min-h-8 cursor-pointer items-center gap-3 self-start"
      >
        <UiCheckbox
          :model-value="!hidden.includes(screen)"
          :data-testid="`show-${screen}`"
          @update:model-value="showScreen(screen, $event === true)"
        />
        <span>{{ $t(`nav.${screen}`) }}</span>
      </label>
    </div>
    <div class="flex flex-col gap-2">
      <span class="ui-label">{{ $t('theme.label') }}</span>
      <ThemeSwitch
        :model-value="session.user?.theme ?? 'system'"
        @update:model-value="(theme) => update({ theme })"
      />
    </div>
    <div class="flex flex-col gap-2">
      <span class="ui-label">{{ $t('settings.profile.weekStart') }}</span>
      <UiSegmented
        :model-value="session.user?.week_start ?? 'monday'"
        :options="weekStarts"
        :label="$t('settings.profile.weekStart')"
        @update:model-value="(week_start) => update({ week_start })"
      />
    </div>
    <div class="flex flex-col gap-2">
      <span class="ui-label">{{ $t('settings.profile.timeFormat') }}</span>
      <UiSegmented
        :model-value="session.user?.time_format ?? '24h'"
        :options="timeFormats"
        :label="$t('settings.profile.timeFormat')"
        @update:model-value="(format) => update({ time_format: format })"
      />
    </div>
    <label v-if="instance.config?.email_enabled" class="flex cursor-pointer items-start gap-3">
      <UiCheckbox
        :model-value="session.user?.email_reminders_enabled ?? false"
        class="mt-0.5"
        data-testid="email-reminders"
        @update:model-value="update({ email_reminders_enabled: $event === true })"
      />
      <span class="flex flex-col">
        <span>{{ $t('settings.profile.emailReminders') }}</span>
        <span class="text-label text-muted">
          {{ $t('settings.profile.emailRemindersHint', { email: session.user?.email }) }}
        </span>
      </span>
    </label>
  </section>
</template>
