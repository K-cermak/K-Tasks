<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  AppWindow,
  Calendar,
  CalendarDays,
  Clock,
  CloudSun,
  Globe,
  Heading1,
  Hourglass,
  ImagePlus,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  Link,
  ListChecks,
  Plus,
  SeparatorHorizontal,
  Sheet,
  SquareKanban,
  TextAlignStart,
} from '@lucide/vue'
import { useAttach } from '@/composables/useAttach'
import type { Layout } from '@/composables/useView'
import { storeBlob, type Upload } from '@/db/attachments'
import type { LocalBlock } from '@/db/schema'
import { validUrl } from '@/db/values'
import { useInstanceStore } from '@/stores/instance'
import { useLibraryStore } from '@/stores/library'
import UiButton from '@/components/ui/UiButton.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import UiSheet from '@/components/ui/UiSheet.vue'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'
import IconColorPicker from '@/components/datasets/IconColorPicker.vue'
import type { CrossKind } from '@/composables/useCross'
import { screens } from '@/screens'
import type { Place } from '@/composables/useWeather'
import { useSessionStore } from '@/stores/session'
import type { TemperatureUnit } from '@/widgets/weather'
import type { Precision } from '@/widgets/countdown'
import { calendarUrl, splitTags, type CalendarSource } from '@/widgets/calendar'
import HueRadio from '@/components/ui/HueRadio.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import TimezoneSelect from '@/components/TimezoneSelect.vue'
import CalendarSources from './CalendarSources.vue'
import CalendarTags from './CalendarTags.vue'
import PlaceSearch from './PlaceSearch.vue'

/**
 * Add block (SPEC 7.2): the kinds and the fields of the chosen one; the block goes in a new row at
 * the end of the page. With `editing` it changes the settings of an existing block instead.
 */
const props = defineProps<{ pageName: string; editing?: LocalBlock | null }>()
const emit = defineEmits<{
  add: [fields: Record<string, unknown>]
  change: [fields: Record<string, unknown>]
  /** The dialog has closed after adding a block, and the focus is the page's to place. */
  settled: []
}>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const instance = useInstanceStore()
const library = useLibraryStore()

type Kind =
  | 'dataset'
  | 'screen'
  | 'heading'
  | 'text'
  | 'link'
  | 'image'
  | 'web'
  | 'divider'
  | 'clock'
  | 'weather'
  | 'countdown'
  | 'calendar'
// In threes, as the rows of the dialog: own data, content, links and division, widgets.
const ALL_KINDS: { kind: Kind; icon: Component }[] = [
  { kind: 'dataset', icon: Sheet },
  { kind: 'screen', icon: CalendarDays },
  { kind: 'calendar', icon: Calendar },
  { kind: 'text', icon: TextAlignStart },
  { kind: 'heading', icon: Heading1 },
  { kind: 'image', icon: ImageIcon },
  { kind: 'link', icon: Link },
  { kind: 'web', icon: AppWindow },
  { kind: 'divider', icon: SeparatorHorizontal },
  { kind: 'clock', icon: Clock },
  { kind: 'countdown', icon: Hourglass },
  { kind: 'weather', icon: CloudSun },
]
// An admin can turn web, weather and calendar blocks off (SPEC 7.7, 7.11, 7.13).
const kinds = computed(() =>
  ALL_KINDS.filter(
    (k) =>
      (k.kind !== 'web' || (instance.config?.web_blocks_enabled ?? true)) &&
      (k.kind !== 'weather' || (instance.config?.weather_blocks_enabled ?? true)) &&
      (k.kind !== 'calendar' || (instance.config?.calendar_blocks_enabled ?? true)),
  ),
)

const kind = ref<Kind>('dataset')
const datasetId = ref<string | null>(null)
const layout = ref<Layout>('list')
const text = ref('')
const linkKind = ref<'page' | 'dataset' | 'url'>('page')
const linkTarget = ref<string>('')
const url = ref('https://')
const title = ref('')
const { pick } = useAttach()
const picture = ref<Upload | null>(null)
const preview = ref<string | null>(null)
const caption = ref('')
const screen = ref<CrossKind>('today')
const SCREENS: CrossKind[] = ['today', 'upcoming', 'starred']
const screenOptions = computed(() =>
  SCREENS.map((value) => ({ value, label: t(screens[value]!.title) })),
)
const session = useSessionStore()
const face = ref<'digital' | 'analog'>('digital')
const faces = computed(() => [
  { value: 'digital' as const, label: t('pages.clock.digital') },
  { value: 'analog' as const, label: t('pages.clock.analog') },
])
const seconds = ref(false)
const zoneMode = ref<'mine' | 'other'>('mine')
const zoneModes = computed(() => [
  { value: 'mine' as const, label: t('pages.clock.zoneMine') },
  { value: 'other' as const, label: t('pages.clock.zoneOther') },
])
const zone = ref('UTC')
const showZone = ref(true)
const place = ref<Place | null>(null)
const forecast = ref<'now' | 'days'>('now')
const forecasts = computed(() => [
  { value: 'now' as const, label: t('pages.weather.now') },
  { value: 'days' as const, label: t('pages.weather.days') },
])
const unit = ref<TemperatureUnit>('c')
const icons = ref<'plain' | 'colored'>('colored')
const iconStyles = computed(() => [
  { value: 'colored' as const, label: t('pages.weather.colored') },
  { value: 'plain' as const, label: t('pages.weather.plain') },
])
const units = [
  { value: 'c' as const, label: '°C' },
  { value: 'f' as const, label: '°F' },
]
const date = ref('')
const time = ref('')
const precision = ref<Precision>('days')
const precisions = computed(() => [
  { value: 'days' as const, label: t('pages.countdown.days') },
  { value: 'minutes' as const, label: t('pages.countdown.minutes') },
  { value: 'seconds' as const, label: t('pages.countdown.seconds') },
])
const yearly = ref(false)
const showDate = ref(true)
const icon = ref('hourglass')
const color = ref('graphite')
const background = ref('')
const alwaysEdit = ref(false)
const calendars = ref<CalendarSource[]>([])
const days = ref('7')
const ranges = computed(() =>
  ['1', '7', '14', '30'].map((value) => ({
    value,
    label: value === '1' ? t('dates.today') : t('views.calc.days', Number(value)),
  })),
)
const showLocation = ref(true)
const showTags = ref(true)
const onlyTags = ref('')
const dividerStyle = ref<'line' | 'space'>('line')
const dividerStyles = computed(() => [
  { value: 'line' as const, label: t('pages.dividerStyles.line') },
  { value: 'space' as const, label: t('pages.dividerStyles.space') },
])

function setPicture(upload: Upload | null): void {
  if (preview.value) URL.revokeObjectURL(preview.value)
  picture.value = upload
  preview.value = upload ? URL.createObjectURL(upload.blob) : null
}
async function pickPicture(): Promise<void> {
  const [upload] = await pick(true)
  if (upload) setPicture(upload)
}
onBeforeUnmount(() => setPicture(null))

watch(open, (value) => {
  if (!value) return
  setPicture(null)
  caption.value = ''
  const block = props.editing
  if (block?.kind === 'clock') {
    kind.value = 'clock'
    face.value = block.face === 'analog' ? 'analog' : 'digital'
    seconds.value = block.seconds
    zoneMode.value = block.zone ? 'other' : 'mine'
    zone.value = block.zone || session.user?.timezone || 'UTC'
    showZone.value = block.show_zone !== false
    return
  }
  if (block?.kind === 'weather') {
    kind.value = 'weather'
    place.value = (block.place ?? null) as Place | null
    forecast.value = block.forecast ? 'days' : 'now'
    unit.value = block.unit === 'f' ? 'f' : 'c'
    icons.value = block.colored ? 'colored' : 'plain'
    return
  }
  if (block?.kind === 'countdown') {
    kind.value = 'countdown'
    title.value = block.title
    date.value = block.date.slice(0, 10)
    time.value = block.date.slice(11)
    precision.value = block.precision as Precision
    yearly.value = block.yearly
    showDate.value = block.show_date
    icon.value = block.icon
    color.value = block.color
    return
  }
  if (block?.kind === 'calendar') {
    kind.value = 'calendar'
    calendars.value = (block.calendars as CalendarSource[]).map((s) => ({ ...s }))
    days.value = String(block.days)
    showLocation.value = block.show_location
    // A block saved here before these settings has neither.
    showTags.value = block.show_tags ?? true
    onlyTags.value = (block.only_tags ?? []).join(', ')
    return
  }
  if (block?.kind === 'text') {
    kind.value = 'text'
    // A block saved here before these settings has neither.
    background.value = block.background ?? ''
    alwaysEdit.value = block.always_edit ?? false
    return
  }
  if (block?.kind === 'screen') {
    kind.value = 'screen'
    screen.value = (block.screen ?? 'today') as CrossKind
    return
  }
  if (block?.kind === 'divider') {
    kind.value = 'divider'
    dividerStyle.value = block.style === 'space' ? 'space' : 'line'
    text.value = block.text
    return
  }
  if (block?.kind === 'web') {
    kind.value = 'web'
    url.value = block.url
    title.value = block.title
    return
  }
  if (block) {
    kind.value = 'link'
    const target = (block.target ?? {}) as { page?: string; dataset?: string; url?: string }
    linkKind.value = target.page ? 'page' : target.dataset ? 'dataset' : 'url'
    linkTarget.value = target.page ?? target.dataset ?? ''
    url.value = target.url ?? 'https://'
    title.value = block.title
    return
  }
  kind.value = 'dataset'
  datasetId.value = library.active[0]?.id ?? null
  layout.value = 'list'
  text.value = ''
  dividerStyle.value = 'line'
  screen.value = 'today'
  face.value = 'digital'
  seconds.value = false
  showZone.value = true
  zoneMode.value = 'mine'
  zone.value = session.user?.timezone || 'UTC'
  place.value = null
  forecast.value = 'now'
  unit.value = 'c'
  icons.value = 'colored'
  date.value = ''
  time.value = ''
  precision.value = 'days'
  yearly.value = false
  showDate.value = true
  icon.value = 'hourglass'
  color.value = 'graphite'
  calendars.value = [{ name: '', url: '', color: 'blue' }]
  days.value = '7'
  showLocation.value = true
  showTags.value = true
  onlyTags.value = ''
  background.value = ''
  alwaysEdit.value = false
  linkKind.value = 'page'
  linkTarget.value = library.pages[0]?.id ?? ''
  url.value = 'https://'
  title.value = ''
})
// A dataset block starts in the layout of the dataset's own view.
watch(datasetId, (value) => {
  const dataset = library.datasets.find((d) => d.id === value)
  if (dataset) layout.value = dataset.layout as Layout
})
watch(linkKind, (value) => {
  if (props.editing && open.value && linkTarget.value) return
  linkTarget.value = value === 'page' ? (library.pages[0]?.id ?? '') : (library.active[0]?.id ?? '')
})

const layouts = computed(() => [
  { value: 'list', label: t('views.layouts.list'), icon: ListChecks },
  { value: 'table', label: t('views.layouts.table'), icon: Sheet },
  { value: 'board', label: t('views.layouts.board'), icon: SquareKanban },
  { value: 'gallery', label: t('views.layouts.gallery'), icon: LayoutGrid },
])
const linkKinds = computed(() => [
  { value: 'page' as const, label: t('pages.kinds.page'), icon: LayoutDashboard },
  { value: 'dataset' as const, label: t('pages.kinds.dataset'), icon: Sheet },
  { value: 'url' as const, label: t('pages.kinds.web'), icon: Globe },
])

const valid = computed(() => {
  if (kind.value === 'dataset') return !!datasetId.value
  if (kind.value === 'link')
    return linkKind.value === 'url' ? validUrl(url.value.trim()) : !!linkTarget.value
  if (kind.value === 'image') return !!picture.value
  if (kind.value === 'weather') return !!place.value
  if (kind.value === 'calendar') return calendars.value.every((s) => calendarUrl(s.url))
  // A year half typed is a valid date of the first centuries.
  if (kind.value === 'countdown') return /^[1-9]\d{3}-/.test(date.value)
  // The server accepts only https:// here, which the app's frame policy also requires.
  if (kind.value === 'web')
    return /^https:\/\//.test(url.value.trim()) && validUrl(url.value.trim())
  return true
})

function fields(): Record<string, unknown> {
  switch (kind.value) {
    case 'dataset': {
      const dataset = library.datasets.find((d) => d.id === datasetId.value)
      // The block starts from the dataset's own view, in the chosen layout.
      const view = dataset
        ? Object.fromEntries(
            [
              'filter',
              'sorts',
              'group',
              'props',
              'calcs',
              'show_done',
              'done_last',
              'freeze_title',
              'card',
            ].map((f) => [f, dataset[f as keyof typeof dataset]]),
          )
        : {}
      return { kind: 'dataset', dataset_id: datasetId.value, ...view, layout: layout.value }
    }
    case 'link':
      return {
        kind: 'link',
        title: title.value.trim(),
        target:
          linkKind.value === 'url'
            ? { url: url.value.trim() }
            : { [linkKind.value]: linkTarget.value },
      }
    case 'image':
      return {
        kind: 'image',
        blob_hash: picture.value!.hash,
        mime: picture.value!.mime,
        image_width: picture.value!.width,
        image_height: picture.value!.height,
        caption: caption.value.trim(),
      }
    case 'web':
      return { kind: 'web', url: url.value.trim(), title: title.value.trim() }
    case 'divider':
      return { kind: 'divider', style: dividerStyle.value, text: text.value.trim() }
    case 'text':
      return { kind: 'text', background: background.value, always_edit: alwaysEdit.value }
    case 'screen':
      return { kind: 'screen', screen: screen.value }
    case 'clock':
      return {
        kind: 'clock',
        face: face.value,
        seconds: seconds.value,
        zone: zoneMode.value === 'other' ? zone.value : '',
        show_zone: showZone.value,
      }
    case 'weather':
      return {
        kind: 'weather',
        // A plain copy: IndexedDB cannot store the reactive proxy.
        place: place.value ? { ...place.value } : null,
        forecast: forecast.value === 'days',
        unit: unit.value,
        colored: icons.value === 'colored',
      }
    case 'countdown':
      return {
        kind: 'countdown',
        title: title.value.trim(),
        date: time.value ? `${date.value}T${time.value.slice(0, 5)}` : date.value,
        precision: precision.value,
        yearly: yearly.value,
        show_date: showDate.value,
        icon: icon.value,
        color: color.value,
      }
    case 'calendar':
      return {
        kind: 'calendar',
        calendars: calendars.value.map((s) => ({
          name: s.name.trim(),
          url: calendarUrl(s.url)!,
          color: s.color,
        })),
        days: Number(days.value),
        show_location: showLocation.value,
        show_tags: showTags.value,
        only_tags: splitTags(onlyTags.value)
          .slice(0, 20)
          .map((name) => name.slice(0, 100)),
      }
    default:
      return { kind: kind.value, text: text.value.trim() }
  }
}

// Set when a new block was added: the focus then goes to it, not back to the button that opened
// the dialog. Returned after the closing animation, it would also take the focus from whatever
// opened meanwhile, such as the new heading's icon picker.
let added = false
function onCloseAutoFocus(event: Event): void {
  if (!added) return
  added = false
  event.preventDefault()
  emit('settled')
}

async function submit(): Promise<void> {
  if (!valid.value) return
  // The bytes wait on this device for the next sync cycle, like an attachment's (SPEC 7.6).
  if (kind.value === 'image' && picture.value) await storeBlob(picture.value)
  if (props.editing) {
    const { kind: _kind, ...rest } = fields()
    emit('change', rest)
  } else {
    added = true
    emit('add', fields())
  }
  open.value = false
}

function newDataset(): void {
  open.value = false
  library.creating = true
}

const tile =
  'flex min-h-12 cursor-pointer items-center gap-2.5 border border-line px-3 text-start aria-checked:border-ink aria-checked:bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))]'
</script>

<template>
  <UiSheet
    v-model:open="open"
    :title="
      editing
        ? $t(
            editing.kind === 'web'
              ? 'pages.editWeb'
              : editing.kind === 'divider'
                ? 'pages.editDivider'
                : editing.kind === 'screen'
                  ? 'pages.editList'
                  : editing.kind === 'clock'
                    ? 'pages.editClock'
                    : editing.kind === 'weather'
                      ? 'pages.editWeather'
                      : editing.kind === 'countdown'
                        ? 'pages.editCountdown'
                        : editing.kind === 'calendar'
                          ? 'pages.editCalendar'
                          : editing.kind === 'text'
                            ? 'pages.editText'
                            : 'pages.editLink',
          )
        : $t('pages.addTitle', { name: pageName })
    "
    @close-auto-focus="onCloseAutoFocus"
  >
    <form class="flex flex-col gap-5" data-testid="add-block" @submit.prevent="submit">
      <div
        v-if="!editing"
        class="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5"
        role="radiogroup"
        :aria-label="$t('pages.kind')"
      >
        <button
          v-for="k in kinds"
          :key="k.kind"
          type="button"
          role="radio"
          :aria-checked="kind === k.kind"
          :class="tile"
          :data-testid="`kind-${k.kind}`"
          @click="kind = k.kind"
        >
          <component :is="k.icon" :size="16" class="shrink-0 text-muted" />
          <b class="min-w-0 font-medium">{{ $t(`pages.kinds.${k.kind}`) }}</b>
        </button>
      </div>

      <template v-if="kind === 'dataset'">
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.kinds.dataset') }}</span>
          <div
            class="flex max-h-60 flex-col overflow-y-auto border border-line"
            role="radiogroup"
            :aria-label="$t('pages.kinds.dataset')"
          >
            <button
              v-for="dataset in library.active"
              :key="dataset.id"
              type="button"
              role="radio"
              :aria-checked="datasetId === dataset.id"
              class="flex min-h-10 cursor-pointer items-center gap-2.5 px-3 text-start aria-checked:bg-[color-mix(in_srgb,var(--ink)_6%,var(--bg))] aria-checked:font-medium"
              :data-testid="`pick-${dataset.name}`"
              @click="datasetId = dataset.id"
            >
              <DatasetIcon :icon="dataset.icon" :color="dataset.color" :size="16" />
              <span class="min-w-0 flex-1 truncate">{{ dataset.name }}</span>
            </button>
            <button
              type="button"
              class="flex min-h-10 cursor-pointer items-center gap-2.5 px-3 text-start text-muted hover:text-ink"
              @click="newDataset"
            >
              <Plus :size="16" />{{ $t('pages.newDataset') }}
            </button>
          </div>
        </div>
        <div class="ui-field">
          <span class="ui-label">{{ $t('views.layout') }}</span>
          <UiSegmented v-model="layout" :options="layouts" :label="$t('views.layout')" />
        </div>
      </template>

      <div v-else-if="kind === 'screen'" class="ui-field">
        <span class="ui-label">{{ $t('pages.screenLabel') }}</span>
        <UiSegmented v-model="screen" :options="screenOptions" :label="$t('pages.screenLabel')" />
      </div>

      <template v-else-if="kind === 'clock'">
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.clock.face') }}</span>
          <UiSegmented v-model="face" :options="faces" :label="$t('pages.clock.face')" />
        </div>
        <label class="flex cursor-pointer items-center gap-3">
          <UiCheckbox v-model="seconds" data-testid="clock-seconds" />
          <span>{{ $t('pages.clock.seconds') }}</span>
        </label>
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.clock.zone') }}</span>
          <UiSegmented v-model="zoneMode" :options="zoneModes" :label="$t('pages.clock.zone')" />
          <TimezoneSelect
            v-if="zoneMode === 'other'"
            id="clock-zone"
            v-model="zone"
            class="mt-1.5"
          />
        </div>
        <label class="flex cursor-pointer items-center gap-3">
          <UiCheckbox v-model="showZone" data-testid="clock-show-zone" />
          <span>{{ $t('pages.clock.showZone') }}</span>
        </label>
      </template>

      <template v-else-if="kind === 'weather'">
        <div class="ui-field">
          <label class="ui-label" for="weather-place">{{ $t('pages.weather.place') }}</label>
          <PlaceSearch id="weather-place" v-model="place" />
        </div>
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.screenLabel') }}</span>
          <UiSegmented v-model="forecast" :options="forecasts" :label="$t('pages.screenLabel')" />
        </div>
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.weather.unit') }}</span>
          <UiSegmented v-model="unit" :options="units" :label="$t('pages.weather.unit')" />
        </div>
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.weather.icons') }}</span>
          <UiSegmented v-model="icons" :options="iconStyles" :label="$t('pages.weather.icons')" />
        </div>
      </template>

      <template v-else-if="kind === 'countdown'">
        <div class="ui-field">
          <label class="ui-label" for="countdown-title">{{ $t('pages.linkTitle') }}</label>
          <div class="flex gap-2">
            <IconColorPicker v-model:icon="icon" v-model:color="color" />
            <input
              id="countdown-title"
              v-model="title"
              class="ui-input flex-1"
              maxlength="200"
              data-testid="countdown-title-input"
            />
          </div>
        </div>
        <div class="flex gap-3">
          <label class="ui-field flex-1">
            <span class="ui-label">{{ $t('properties.types.date') }}</span>
            <input
              v-model="date"
              class="ui-input"
              type="date"
              max="9999-12-31"
              required
              data-testid="countdown-date-input"
            />
          </label>
          <label class="ui-field flex-1">
            <span class="ui-label">{{ $t('values.time') }}</span>
            <input v-model="time" class="ui-input" type="time" data-testid="countdown-time-input" />
          </label>
        </div>
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.screenLabel') }}</span>
          <UiSegmented v-model="precision" :options="precisions" :label="$t('pages.screenLabel')" />
        </div>
        <label class="flex cursor-pointer items-center gap-3">
          <UiCheckbox v-model="yearly" data-testid="countdown-yearly" />
          <span>{{ $t('pages.countdown.yearly') }}</span>
        </label>
        <label class="flex cursor-pointer items-center gap-3">
          <UiCheckbox v-model="showDate" data-testid="countdown-show-date" />
          <span>{{ $t('pages.countdown.showDate') }}</span>
        </label>
      </template>

      <template v-else-if="kind === 'calendar'">
        <CalendarSources v-model="calendars" />
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.screenLabel') }}</span>
          <UiSegmented v-model="days" :options="ranges" :label="$t('pages.screenLabel')" />
        </div>
        <label class="flex cursor-pointer items-center gap-3">
          <UiCheckbox v-model="showLocation" data-testid="calendar-show-location" />
          <span>{{ $t('pages.calendar.showLocation') }}</span>
        </label>
        <label class="flex cursor-pointer items-center gap-3">
          <UiCheckbox v-model="showTags" data-testid="calendar-show-tags" />
          <span>{{ $t('pages.calendar.showTags') }}</span>
        </label>
        <CalendarTags v-model="onlyTags" :block-id="editing?.id" />
      </template>

      <template v-else-if="kind === 'divider'">
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.dividerStyle') }}</span>
          <UiSegmented
            v-model="dividerStyle"
            :options="dividerStyles"
            :label="$t('pages.dividerStyle')"
          />
        </div>
        <label class="ui-field">
          <span class="ui-label">{{ $t('pages.dividerLabel') }}</span>
          <input v-model="text" class="ui-input" maxlength="200" data-testid="divider-label" />
        </label>
      </template>

      <label v-else-if="kind === 'heading'" class="ui-field">
        <span class="ui-label">{{ $t('pages.kinds.heading') }}</span>
        <input v-model="text" class="ui-input" maxlength="200" data-testid="block-text" />
      </label>

      <template v-else-if="kind === 'text'">
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.background') }}</span>
          <HueRadio v-model="background" class="flex-wrap" :label="$t('pages.background')" />
        </div>
        <label class="flex cursor-pointer items-center gap-3">
          <UiCheckbox v-model="alwaysEdit" data-testid="always-edit" />
          <span>{{ $t('pages.editWhileViewing') }}</span>
        </label>
      </template>

      <template v-else-if="kind === 'link'">
        <div class="ui-field">
          <span class="ui-label">{{ $t('pages.linkTo') }}</span>
          <UiSegmented v-model="linkKind" :options="linkKinds" :label="$t('pages.linkTo')" />
        </div>
        <label v-if="linkKind === 'url'" class="ui-field">
          <span class="ui-label">{{ $t('pages.address') }}</span>
          <input
            v-model="url"
            class="ui-input"
            type="url"
            maxlength="2048"
            data-testid="link-url"
          />
        </label>
        <label v-else class="ui-field">
          <span class="ui-label">{{ $t(`pages.kinds.${linkKind}`) }}</span>
          <select v-model="linkTarget" class="ui-select" data-testid="link-target">
            <template v-if="linkKind === 'page'">
              <option v-for="p in library.pages" :key="p.id" :value="p.id">{{ p.name }}</option>
            </template>
            <template v-else>
              <option v-for="d in library.active" :key="d.id" :value="d.id">{{ d.name }}</option>
            </template>
          </select>
        </label>
        <label class="ui-field">
          <span class="ui-label">{{ $t('pages.linkTitle') }}</span>
          <input v-model="title" class="ui-input" maxlength="200" />
        </label>
      </template>

      <template v-else-if="kind === 'image'">
        <button
          type="button"
          class="flex h-44 cursor-pointer items-center justify-center gap-2 overflow-hidden border border-dashed border-line-hover text-muted hover:text-ink"
          data-testid="pick-image"
          @click="pickPicture"
        >
          <img v-if="preview" :src="preview" alt="" class="size-full object-cover" />
          <template v-else><ImagePlus :size="18" />{{ $t('pages.pickImage') }}</template>
        </button>
        <label class="ui-field">
          <span class="ui-label">{{ $t('pages.caption') }}</span>
          <input v-model="caption" class="ui-input" maxlength="500" />
        </label>
      </template>

      <template v-else-if="kind === 'web'">
        <label class="ui-field">
          <span class="ui-label">{{ $t('pages.address') }}</span>
          <input v-model="url" class="ui-input" type="url" maxlength="2048" data-testid="web-url" />
          <span class="ui-hint">{{ $t('pages.webAddressHint') }}</span>
        </label>
        <label class="ui-field">
          <span class="ui-label">{{ $t('pages.linkTitle') }}</span>
          <input v-model="title" class="ui-input" maxlength="200" data-testid="web-title-input" />
        </label>
        <ul class="ui-hint flex list-disc flex-col gap-1 ps-4" data-testid="web-limits">
          <li>{{ $t('pages.webLimits.embedding') }}</li>
          <li>{{ $t('pages.webLimits.signIn') }}</li>
          <li>{{ $t('pages.webLimits.offline') }}</li>
        </ul>
      </template>

      <div class="ui-dialog__actions">
        <UiButton @click="open = false">{{ $t('common.cancel') }}</UiButton>
        <UiButton type="submit" variant="primary" :disabled="!valid" data-testid="add-block-submit">
          {{ editing ? $t('common.save') : $t('pages.addToEnd') }}
        </UiButton>
      </div>
    </form>
  </UiSheet>
</template>
