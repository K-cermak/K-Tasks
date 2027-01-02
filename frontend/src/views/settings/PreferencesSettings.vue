<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useProfileUpdate, type ProfileUpdate } from '@/composables/useProfileUpdate'
import { useSessionStore } from '@/stores/session'
import ThemeSwitch from '@/components/ThemeSwitch.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiField from '@/components/ui/UiField.vue'

const { t } = useI18n()
const session = useSessionStore()
const update = useProfileUpdate()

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
</script>

<template>
  <section class="flex flex-col gap-5">
    <h2 class="ui-section-title">{{ $t('settings.preferences.title') }}</h2>
    <div class="flex flex-col gap-2">
      <span class="ui-label">{{ $t('theme.label') }}</span>
      <ThemeSwitch
        :model-value="session.user?.theme ?? 'system'"
        @update:model-value="(theme) => update({ theme })"
      />
    </div>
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
    <div
      class="flex flex-col gap-2"
      role="group"
      :aria-label="$t('settings.preferences.newDatasets')"
    >
      <span class="ui-label">{{ $t('settings.preferences.newDatasets') }}</span>
      <label class="flex min-h-8 cursor-pointer items-center gap-3 self-start">
        <UiCheckbox
          :model-value="session.user?.new_dataset_count ?? true"
          data-testid="new-dataset-count"
          @update:model-value="update({ new_dataset_count: $event === true })"
        />
        <span>{{ $t('datasets.showCount') }}</span>
      </label>
    </div>
    <div
      class="flex flex-col gap-2"
      role="group"
      :aria-label="$t('settings.preferences.newBlocks')"
    >
      <span class="ui-label">{{ $t('settings.preferences.newBlocks') }}</span>
      <label class="flex min-h-8 cursor-pointer items-center gap-3 self-start">
        <UiCheckbox
          :model-value="session.user?.new_block_header ?? true"
          data-testid="new-block-header"
          @update:model-value="update({ new_block_header: $event === true })"
        />
        <span>{{ $t('pages.showHeader') }}</span>
      </label>
    </div>
  </section>
</template>
