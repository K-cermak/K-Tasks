<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { formatBytes } from '@/format'
import { deviceSettings, setDeviceSettings } from '@/db/meta'
import { db } from '@/db/schema'
import { useSyncStore } from '@/stores/sync'
import { parseTextSize, setTextSize, textSizes, type TextSize } from '@/textSize'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiField from '@/components/ui/UiField.vue'

const sync = useSyncStore()
const onDemand = ref(false)
const textSize = ref<TextSize>('m')
const usage = ref<number | null>(null)

onMounted(async () => {
  const settings = await deviceSettings(db)
  onDemand.value = settings.downloadOnDemand
  textSize.value = settings.textSize
  usage.value = (await navigator.storage?.estimate?.())?.usage ?? null
})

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
    <p v-if="usage !== null" class="ui-meta" data-testid="device-usage">
      {{ $t('settings.device.usage', { size: formatBytes(usage) }) }}
    </p>
  </section>
</template>
