<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxViewport,
} from 'reka-ui'
import { api, call, isFailure } from '@/api/client'
import type { components } from '@/api/schema'
import type { Place } from '@/composables/useWeather'

/** Finds a place by name through the server's geocoding (SPEC 7.11); never the device's location. */
defineProps<{ id: string }>()
const model = defineModel<Place | null>({ required: true })

type Found = components['schemas']['WeatherPlace']
const { locale } = useI18n()
const query = ref(model.value?.name ?? '')
const found = ref<Found[]>([])
const failed = ref(false)
const searched = ref(false)
const listOpen = ref(false)
const selected = ref<Found | null>(model.value ? { ...model.value, region: '' } : null)
const samePlace = (a: Found | null, b: Found | null) => a?.lat === b?.lat && a?.lon === b?.lon

let timer: ReturnType<typeof setTimeout> | undefined
let latest = 0
watch(query, (value) => {
  clearTimeout(timer)
  const text = value.trim()
  if (text.length < 2 || text === model.value?.name) {
    found.value = []
    searched.value = false
    return
  }
  // Waits for a pause in typing, so each keystroke is not a request.
  timer = setTimeout(() => void search(text), 300)
})
async function search(text: string): Promise<void> {
  const mine = ++latest
  try {
    const lang = locale.value.split('-')[0]!.toLowerCase()
    const result = await call(() =>
      api.GET('/api/v1/weather/places', { params: { query: { q: text, lang } } }),
    )
    if (mine !== latest) return
    found.value = result
    failed.value = false
  } catch (e) {
    if (!isFailure(e)) throw e
    if (mine === latest) failed.value = true
  }
  if (mine === latest) {
    searched.value = true
    listOpen.value = true
  }
}

watch(selected, (place) => {
  if (place) model.value = { name: place.name, lat: place.lat, lon: place.lon }
})
const key = (place: Found) => `${place.lat},${place.lon}`
</script>

<template>
  <ComboboxRoot v-model="selected" v-model:open="listOpen" :by="samePlace" ignore-filter>
    <ComboboxAnchor class="w-full">
      <ComboboxInput
        :id="id"
        v-model="query"
        class="ui-input w-full"
        :display-value="(place: Found | null) => place?.name ?? ''"
        autocomplete="off"
        spellcheck="false"
        data-testid="place-input"
      />
    </ComboboxAnchor>
    <ComboboxPortal v-if="searched">
      <ComboboxContent
        position="popper"
        :side-offset="4"
        :collision-padding="12"
        class="ui-panel z-[60] w-(--reka-combobox-trigger-width)"
      >
        <ComboboxViewport class="max-h-72 overflow-y-auto py-1">
          <ComboboxEmpty class="px-3 py-2 text-label text-muted">
            {{ failed ? $t('pages.weather.searchFailed') : $t('pages.weather.noPlaces') }}
          </ComboboxEmpty>
          <ComboboxItem
            v-for="place in found"
            :key="key(place)"
            :value="place"
            class="ui-menu-item h-auto! min-h-10 flex-col items-start! justify-center gap-0 py-1.5"
            :data-testid="`place-${key(place)}`"
          >
            <span>{{ place.name }}</span>
            <span v-if="place.region" class="ui-meta">{{ place.region }}</span>
          </ComboboxItem>
        </ComboboxViewport>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>
