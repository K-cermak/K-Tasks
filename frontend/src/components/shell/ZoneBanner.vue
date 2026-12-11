<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { deviceTimeZone } from '@/device'
import { useSessionStore } from '@/stores/session'
import { useSnackbarStore } from '@/stores/snackbar'
import UiNotice from '@/components/ui/UiNotice.vue'

/**
 * When the device is in another zone than the profile, as when travelling, offers to switch, as in
 * K-Calendar (SPEC 10). Dismissing it lasts for this session and this zone.
 */
const { t } = useI18n()
const session = useSessionStore()
const snackbar = useSnackbarStore()
const device = deviceTimeZone()
const KEY = 'zone-banner-dismissed'

function dismissedFor(): string | null {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

const dismissed = ref(dismissedFor() === device)
const visible = computed(
  () => !!device && !!session.user && session.user.timezone !== device && !dismissed.value,
)

function dismiss(): void {
  dismissed.value = true
  try {
    if (device) sessionStorage.setItem(KEY, device)
  } catch {
    // Without storage the banner comes back on the next visit, which is acceptable.
  }
}

async function switchZone(): Promise<void> {
  if (!device) return
  await session.updateProfile({ timezone: device })
  snackbar.show(t('common.saved'))
}
</script>

<template>
  <UiNotice
    v-if="visible"
    tone="info"
    class="mx-auto w-full max-w-[600px]"
    data-testid="zone-banner"
  >
    <p>{{ $t('zone.differs', { device, profile: session.user?.timezone }) }}</p>
    <div class="mt-1 flex flex-wrap gap-x-4">
      <button
        type="button"
        class="ui-hit cursor-pointer font-medium text-accent"
        data-testid="zone-switch"
        @click="switchZone"
      >
        {{ $t('zone.switch', { device }) }}
      </button>
      <button type="button" class="ui-hit cursor-pointer text-muted" @click="dismiss">
        {{ $t('pwa.dismiss') }}
      </button>
    </div>
  </UiNotice>
</template>
