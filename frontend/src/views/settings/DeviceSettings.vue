<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { formatBytes } from '@/format'
import { downloadedFilesSize, removeDownloadedFiles } from '@/db/blobs'
import { deviceSettings, setDeviceSettings } from '@/db/meta'
import { db } from '@/db/schema'
import { useSyncStore } from '@/stores/sync'
import { parseTextSize, setTextSize, textSizes, type TextSize } from '@/textSize'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiField from '@/components/ui/UiField.vue'

const sync = useSyncStore()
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
