<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Bell, BellOff } from '@lucide/vue'
import { formatBytes } from '@/format'
import { downloadedFilesSize, removeDownloadedFiles } from '@/db/blobs'
import { deviceSettings, setDeviceSettings } from '@/db/meta'
import { db } from '@/db/schema'
import { useSubmit } from '@/composables/useSubmit'
import { isIosSafari } from '@/pwa'
import { isSubscribed, pushSupported, subscribe, unsubscribe } from '@/push'
import { useInstanceStore } from '@/stores/instance'
import { useSyncStore } from '@/stores/sync'
import { parseTextSize, setTextSize, textSizes, type TextSize } from '@/textSize'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiNotice from '@/components/ui/UiNotice.vue'
import UiField from '@/components/ui/UiField.vue'

const sync = useSyncStore()
const instance = useInstanceStore()

// Reminders on this device (SPEC 10). Permission is asked only from the button.
const ios = isIosSafari()
const supported = pushSupported()
const subscribed = ref(false)
const denied = ref(supported && Notification.permission === 'denied')
const push = useSubmit()

async function turnOn(): Promise<void> {
  const key = instance.config?.vapid_public_key
  if (!key) return
  await push.run(async () => {
    const result = await subscribe(key)
    denied.value = result === 'denied'
    subscribed.value = result === 'granted'
  })
}

async function turnOff(): Promise<void> {
  await push.run(async () => {
    await unsubscribe()
    subscribed.value = false
  })
}
const onDemand = ref(false)
const textSize = ref<TextSize>('m')
const usage = ref<number | null>(null)
const files = ref(0)

onMounted(async () => {
  const settings = await deviceSettings(db)
  onDemand.value = settings.downloadOnDemand
  textSize.value = settings.textSize
  usage.value = (await navigator.storage?.estimate?.())?.usage ?? null
  files.value = await downloadedFilesSize()
  if (supported && !ios) subscribed.value = await isSubscribed().catch(() => false)
})

async function removeFiles(): Promise<void> {
  await removeDownloadedFiles()
  files.value = await downloadedFilesSize()
}

async function setOnDemand(value: boolean): Promise<void> {
  onDemand.value = value
  await setDeviceSettings(db, { downloadOnDemand: value })
  if (!value) sync.syncNow()
}

async function chooseTextSize(event: Event): Promise<void> {
  const size = parseTextSize((event.target as HTMLSelectElement).value)
  if (!size) return
  textSize.value = size
  await setTextSize(size)
}
</script>

<template>
  <section class="flex flex-col gap-5">
    <h2 class="ui-section-title">{{ $t('settings.device.title') }}</h2>
    <p class="text-muted">{{ $t('settings.device.intro') }}</p>
    <UiField
      :label="$t('settings.device.textSize')"
      for="device-text-size"
      :hint="$t('settings.device.textSizeHint')"
    >
      <select
        id="device-text-size"
        class="ui-select"
        :value="textSize"
        data-testid="device-text-size"
        @change="chooseTextSize"
      >
        <option v-for="size in textSizes" :key="size" :value="size">
          {{ $t(`settings.device.textSizes.${size}`) }}
        </option>
      </select>
    </UiField>
    <div class="flex flex-col gap-3" data-testid="push-settings">
      <h3 class="font-medium">{{ $t('settings.device.notifications') }}</h3>
      <p class="text-label text-muted">{{ $t('settings.device.notificationsIntro') }}</p>
      <UiNotice v-if="ios" tone="info">{{ $t('settings.device.iosPush') }}</UiNotice>
      <UiNotice v-else-if="!supported" tone="warning">{{ $t('settings.device.noPush') }}</UiNotice>
      <UiNotice v-else-if="denied" tone="warning">{{ $t('settings.device.pushDenied') }}</UiNotice>
      <template v-else>
        <UiNotice v-if="subscribed" tone="success">{{ $t('settings.device.pushOn') }}</UiNotice>
        <UiButton
          v-if="subscribed"
          class="self-start"
          :disabled="push.pending.value"
          data-testid="push-off"
          @click="turnOff"
        >
          <BellOff :size="16" /> {{ $t('settings.device.pushTurnOff') }}
        </UiButton>
        <UiButton
          v-else
          variant="primary"
          class="self-start"
          :disabled="push.pending.value || !instance.config?.vapid_public_key"
          data-testid="push-on"
          @click="turnOn"
        >
          <Bell :size="16" /> {{ $t('settings.device.pushTurnOn') }}
        </UiButton>
      </template>
      <UiNotice v-if="push.error.value" tone="error">{{ push.error.value }}</UiNotice>
    </div>
    <label class="flex cursor-pointer items-start gap-3">
      <UiCheckbox
        :model-value="onDemand"
        class="mt-0.5"
        data-testid="device-on-demand"
        @update:model-value="setOnDemand($event === true)"
      />
      <span class="flex flex-col">
        <span>{{ $t('settings.downloadOnDemand') }}</span>
        <span class="text-label text-muted">{{ $t('settings.device.onDemandHint') }}</span>
      </span>
    </label>
    <div class="flex flex-wrap items-center gap-3">
      <span data-testid="device-files">
        {{ $t('settings.device.files', { size: formatBytes(files) }) }}
      </span>
      <UiButton v-if="files > 0" size="sm" data-testid="remove-files" @click="removeFiles">
        {{ $t('settings.device.removeFiles') }}
      </UiButton>
    </div>
    <p v-if="usage !== null" class="ui-meta" data-testid="device-usage">
      {{ $t('settings.device.usage', { size: formatBytes(usage) }) }}
    </p>
  </section>
</template>
