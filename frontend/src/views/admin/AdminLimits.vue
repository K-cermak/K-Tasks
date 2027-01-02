<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { api, call } from '@/api/client'
import type { components } from '@/api/schema'
import { useSubmit } from '@/composables/useSubmit'
import { useConfirmStore } from '@/stores/confirm'
import { useInstanceStore } from '@/stores/instance'
import { useSnackbarStore } from '@/stores/snackbar'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiField from '@/components/ui/UiField.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiNotice from '@/components/ui/UiNotice.vue'
import { MB, mbText } from './storage'

const i18n = useI18n()
const confirm = useConfirmStore()
const snackbar = useSnackbarStore()
const instance = useInstanceStore()
const load = useSubmit()
const defaultLimitMb = ref('')
const defaultLimitSave = useSubmit()
const webBlocks = ref(true)
const webToggle = useSubmit()
const weatherBlocks = ref(true)
const weatherToggle = useSubmit()
const calendarBlocks = ref(true)
const calendarToggle = useSubmit()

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

async function refresh(): Promise<void> {
  await load.run(async () => {
    const s = await call(() => api.GET('/api/v1/admin/settings'))
    defaultLimitMb.value = mbText(s.default_storage_limit_bytes)
    webBlocks.value = s.web_blocks_enabled
    weatherBlocks.value = s.weather_blocks_enabled
    calendarBlocks.value = s.calendar_blocks_enabled
    showLimits(s)
  })
}

async function saveDefaultLimit(): Promise<void> {
  const text = defaultLimitMb.value.trim().replace(',', '.')
  const bytes = text ? Math.round(Number(text) * MB) : null
  if (bytes !== null && (!Number.isFinite(bytes) || bytes < 0)) return
  await defaultLimitSave.run(async () => {
    const result = await call(() =>
      api.PATCH('/api/v1/admin/settings', { body: { default_storage_limit_bytes: bytes } }),
    )
    defaultLimitMb.value = mbText(result.default_storage_limit_bytes)
  })
  if (!defaultLimitSave.error.value) snackbar.show(i18n.t('common.saved'))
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

async function setWeatherBlocks(value: boolean): Promise<void> {
  await weatherToggle.run(async () => {
    const result = await call(() =>
      api.PATCH('/api/v1/admin/settings', { body: { weather_blocks_enabled: value } }),
    )
    weatherBlocks.value = result.weather_blocks_enabled
    await instance.load()
  })
  if (!weatherToggle.error.value) snackbar.show(i18n.t('common.saved'))
}

async function setCalendarBlocks(value: boolean): Promise<void> {
  await calendarToggle.run(async () => {
    const result = await call(() =>
      api.PATCH('/api/v1/admin/settings', { body: { calendar_blocks_enabled: value } }),
    )
    calendarBlocks.value = result.calendar_blocks_enabled
    await instance.load()
  })
  if (!calendarToggle.error.value) snackbar.show(i18n.t('common.saved'))
}

onMounted(refresh)
</script>

<template>
  <UiNotice v-if="load.error.value" tone="error">{{ load.error.value }}</UiNotice>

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
    <UiNotice v-if="defaultLimitSave.error.value" tone="error">
      {{ defaultLimitSave.error.value }}
    </UiNotice>
  </section>

  <section class="flex flex-col gap-3" data-testid="instance-limits">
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

  <section class="flex flex-col gap-3">
    <h2 class="ui-section-title">{{ $t('admin.weatherBlocks.title') }}</h2>
    <label class="flex cursor-pointer items-start gap-3">
      <UiCheckbox
        :model-value="weatherBlocks"
        :disabled="weatherToggle.pending.value"
        class="mt-0.5"
        data-testid="weather-blocks-toggle"
        @update:model-value="setWeatherBlocks($event === true)"
      />
      <span class="flex flex-col">
        <span>{{ $t('admin.weatherBlocks.label') }}</span>
        <span class="text-label text-muted">{{ $t('admin.weatherBlocks.hint') }}</span>
      </span>
    </label>
    <UiNotice v-if="weatherToggle.error.value" tone="error">{{
      weatherToggle.error.value
    }}</UiNotice>
  </section>

  <section class="flex flex-col gap-3">
    <h2 class="ui-section-title">{{ $t('admin.calendarBlocks.title') }}</h2>
    <label class="flex cursor-pointer items-start gap-3">
      <UiCheckbox
        :model-value="calendarBlocks"
        :disabled="calendarToggle.pending.value"
        class="mt-0.5"
        data-testid="calendar-blocks-toggle"
        @update:model-value="setCalendarBlocks($event === true)"
      />
      <span class="flex flex-col">
        <span>{{ $t('admin.calendarBlocks.label') }}</span>
        <span class="text-label text-muted">{{ $t('admin.calendarBlocks.hint') }}</span>
      </span>
    </label>
    <UiNotice v-if="calendarToggle.error.value" tone="error">{{
      calendarToggle.error.value
    }}</UiNotice>
  </section>
</template>
