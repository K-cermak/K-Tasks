<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { VueDraggable } from 'vue-draggable-plus'
import { ArrowRightLeft, GripVertical, Plus, Trash2, X } from '@lucide/vue'
import { deleteOption, deleteProperty } from '@/actions'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import type { DatasetData } from '@/composables/useDataset'
import { addOption, conversionPreview } from '@/db/datasets'
import { insertKeys } from '@/db/positions'
import { update } from '@/db/repo'
import type { NumberConfig } from '@/display'
import { db, type LocalOption, type LocalProperty } from '@/db/schema'
import { useConfirmStore } from '@/stores/confirm'
import { textIn } from '@/i18n'
import { useSessionStore } from '@/stores/session'
import UiButton from '@/components/ui/UiButton.vue'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import ColorSwatch from './ColorSwatch.vue'
import NumberLook from './NumberLook.vue'
import { PROPERTY_TYPES, TYPE_ICONS } from './propertyTypes'

/**
 * One property in the editor (SPEC 8.3): name, type with the count of values a change converts and
 * drops, role, options with colours and, for a status, its three groups, the settings of numbers
 * and dates, and Delete.
 */
const props = defineProps<{ property: LocalProperty; data: DatasetData }>()
const emit = defineEmits<{ deleted: [] }>()

const { t } = useI18n()
const confirm = useConfirmStore()
const session = useSessionStore()

const dataset = computed(() => props.data.dataset.value!)
const options = computed(() => props.data.optionsOf.value.get(props.property.id) ?? [])
const hasOptions = computed(() => ['select', 'multi', 'status'].includes(props.property.type))

// Name, saved as typed.
const name = ref(props.property.name)
const nameSave = useDebouncedSave(async () => {
  const value = name.value.trim()
  if (value && value !== props.property.name)
    await update('property', props.property.id, { name: value })
})
watch(
  () => props.property.name,
  (value) => {
    if (!nameSave.pending()) name.value = value
  },
)

// Type: a change first says what it does to the values, unless there are none to touch.
const pendingType = ref<string | null>(null)
const preview = ref<{ converted: number; dropped: number } | null>(null)

async function yesWord(): Promise<string> {
  const user = session.user
  const language = user?.locale !== 'system' ? user?.locale : user?.device_locale
  return textIn(language ?? 'en', 'conversion.yes')
}

async function chooseType(type: string): Promise<void> {
  if (type === props.property.type) {
    pendingType.value = null
    return
  }
  pendingType.value = type
  preview.value = null
  const result = await conversionPreview(props.property, type, await yesWord())
  // Another tile may have been chosen meanwhile.
  if (pendingType.value !== type) return
  preview.value = result
  if (!result.converted && !result.dropped) await applyType()
}

async function applyType(): Promise<void> {
  const type = pendingType.value
  pendingType.value = null
  if (type) await update('property', props.property.id, { type })
}

// Role (SPEC 4.4).
const roleOptions = computed(() => {
  const list: { value: string; label: string }[] = [
    { value: 'none', label: t('properties.roles.none') },
  ]
  if (['checkbox', 'status'].includes(props.property.type)) {
    list.push({ value: 'done', label: t('properties.roles.done') })
  }
  if (props.property.type === 'date') list.push({ value: 'due', label: t('properties.roles.due') })
  return list
})
const role = computed({
  get: () =>
    dataset.value.done_property_id === props.property.id
      ? 'done'
      : dataset.value.due_property_id === props.property.id
        ? 'due'
        : 'none',
  set: (value: string) => {
    const fields: Record<string, unknown> = {}
    if (value === 'done') fields.done_property_id = props.property.id
    else if (value === 'due') fields.due_property_id = props.property.id
    else if (role.value === 'done') fields.done_property_id = null
    else if (role.value === 'due') fields.due_property_id = null
    void update('dataset', dataset.value.id, fields)
  },
})
const roleHint = computed(() =>
  props.property.type === 'date' ? t('properties.dueHint') : t('properties.doneHint'),
)

// Number and date settings.
const config = computed(() => props.property.config as Record<string, unknown>)
// The config is saved whole, so changes wait for each other and start from the stored one: leaving
// a field and choosing a colour with the same click are two changes, and both must stay.
let saving: Promise<unknown> = Promise.resolve()
function setConfig(patch: Record<string, unknown>): void {
  const id = props.property.id
  saving = saving.then(async () => {
    const row = await db.properties.get(id)
    if (row) await update('property', id, { config: { ...row.config, ...patch } })
  })
}
const formats = computed(() => [
  { value: 'number', label: t('properties.number.number') },
  { value: 'percent', label: t('properties.number.percent') },
  { value: 'currency', label: t('properties.number.currency') },
])

// Options, by status group for a status.
const GROUPS = ['todo', 'progress', 'done'] as const
const lists = ref<LocalOption[][]>([])
let dragging = false
function refresh(): void {
  if (dragging) return
  lists.value =
    props.property.type === 'status'
      ? GROUPS.map((g) => options.value.filter((o) => o.group === g))
      : [[...options.value]]
}
watch(options, refresh, { immediate: true })

// One option moves per drag: it gets a place among the options of the list it landed in, and
// for a status that list's group.
async function onDragEnd(event: { item: HTMLElement }): Promise<void> {
  dragging = false
  const id = event.item.dataset.option
  const index = lists.value.findIndex((list) => list.some((o) => o.id === id))
  const list = lists.value[index]
  const option = list?.find((o) => o.id === id)
  if (!list || !option) return refresh()
  const others = list.filter((o) => o.id !== id)
  const at = list.indexOf(option)
  const fields: Record<string, unknown> = {}
  const prev = others[at - 1]?.position
  const next = others[at]?.position
  if ((prev && prev >= option.position) || (next && next <= option.position)) {
    fields.position = insertKeys(
      others.map((o) => o.position),
      at,
    )[0]
  }
  const group = props.property.type === 'status' ? GROUPS[index]! : null
  if (group !== option.group) fields.group = group
  if (Object.keys(fields).length) await update('option', option.id, fields)
  refresh()
}

const drafts = new Map<string, string>()
const optionSave = useDebouncedSave(async () => {
  const entries = [...drafts]
  drafts.clear()
  for (const [id, value] of entries)
    if (value.trim()) await update('option', id, { name: value.trim() })
})
function renameOption(option: LocalOption, value: string): void {
  drafts.set(option.id, value)
  optionSave.schedule()
}

async function newOption(group: string | null): Promise<void> {
  const base = t('properties.newOption')
  await addOption(props.property, base, group)
}

async function removeOption(option: LocalOption): Promise<void> {
  const yes = await confirm.ask({
    title: t('properties.deleteOptionTitle', { name: option.name }),
    message: t('properties.deleteOptionMessage'),
    confirmLabel: t('properties.delete'),
    danger: true,
  })
  if (yes) await deleteOption(option)
}

async function remove(): Promise<void> {
  const yes = await confirm.ask({
    title: t('properties.deleteTitle', { name: props.property.name }),
    message: t('properties.deleteMessage'),
    confirmLabel: t('properties.delete'),
    danger: true,
  })
  if (!yes) return
  emit('deleted')
  await deleteProperty(props.property)
}
</script>

<template>
  <div class="flex flex-col gap-5" data-testid="property-editor">
    <label class="ui-field">
      <span class="ui-label">{{ $t('properties.name') }}</span>
      <input
        v-model="name"
        class="ui-input"
        maxlength="100"
        data-testid="property-name"
        @input="nameSave.schedule"
        @blur="nameSave.flush"
        @keydown.enter.prevent="nameSave.flush"
      />
    </label>

    <div class="ui-field">
      <span id="type-label" class="ui-label">{{ $t('properties.type') }}</span>
      <div
        class="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5"
        role="radiogroup"
        aria-labelledby="type-label"
      >
        <button
          v-for="type in PROPERTY_TYPES"
          :key="type"
          type="button"
          role="radio"
          :aria-checked="(pendingType ?? property.type) === type"
          class="flex min-h-9 cursor-pointer items-center gap-2 border border-line px-2.5 text-label disabled:cursor-default disabled:opacity-40 aria-checked:border-ink aria-checked:bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))] aria-checked:font-medium pointer-coarse:min-h-11"
          :data-testid="`type-${type}`"
          @click="chooseType(type)"
        >
          <component :is="TYPE_ICONS[type]" :size="15" class="text-muted" />
          {{ $t(`properties.types.${type}`) }}
        </button>
      </div>
      <div
        v-if="pendingType && preview"
        class="ui-notice ui-notice--warning mt-2"
        data-testid="type-change"
      >
        <ArrowRightLeft :size="16" class="ui-notice__icon" />
        <div class="flex flex-col gap-2">
          <span>
            <template v-if="preview.converted">
              {{ $t('properties.convertCount', { count: preview.converted }, preview.converted) }}
            </template>
            <template v-if="preview.dropped">
              {{ $t('properties.dropCount', { count: preview.dropped }, preview.dropped) }}
            </template>
          </span>
          <div class="flex gap-2">
            <UiButton size="sm" @click="pendingType = null">{{ $t('common.cancel') }}</UiButton>
            <UiButton
              size="sm"
              :variant="preview?.dropped ? 'danger' : 'primary'"
              :disabled="!preview"
              data-testid="apply-type"
              @click="applyType"
            >
              {{ $t('properties.changeType') }}
            </UiButton>
          </div>
        </div>
      </div>
    </div>

    <div v-if="roleOptions.length > 1" class="ui-field">
      <span class="ui-label">{{ $t('properties.role') }}</span>
      <UiSegmented v-model="role" :options="roleOptions" :label="$t('properties.role')" />
      <span class="ui-hint">{{ roleHint }}</span>
    </div>

    <template v-if="property.type === 'number'">
      <div class="ui-field">
        <span class="ui-label">{{ $t('properties.number.format') }}</span>
        <UiSegmented
          :model-value="(config.format as string) ?? 'number'"
          :options="formats"
          :label="$t('properties.number.format')"
          @update:model-value="(format) => setConfig({ format })"
        />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <label class="ui-field">
          <span class="ui-label">{{ $t('properties.number.decimals') }}</span>
          <select
            class="ui-select"
            :value="config.decimals ?? ''"
            @change="
              (e) =>
                setConfig({
                  decimals:
                    (e.target as HTMLSelectElement).value === ''
                      ? null
                      : Number((e.target as HTMLSelectElement).value),
                })
            "
          >
            <option value="">{{ $t('properties.number.asEntered') }}</option>
            <option v-for="n in 7" :key="n" :value="n - 1">{{ n - 1 }}</option>
          </select>
        </label>
        <label v-if="config.format === 'currency'" class="ui-field">
          <span class="ui-label">{{ $t('properties.number.currencyCode') }}</span>
          <input
            class="ui-input uppercase"
            :value="config.currency as string"
            maxlength="3"
            @change="
              (e) =>
                /^[A-Za-z]{3}$/.test((e.target as HTMLInputElement).value) &&
                setConfig({ currency: (e.target as HTMLInputElement).value.toUpperCase() })
            "
          />
        </label>
        <label v-else-if="config.format !== 'percent'" class="ui-field">
          <span class="ui-label">{{ $t('properties.number.unit') }}</span>
          <input
            class="ui-input"
            :value="config.unit as string"
            maxlength="10"
            @change="(e) => setConfig({ unit: (e.target as HTMLInputElement).value.trim() })"
          />
        </label>
      </div>
      <label class="flex min-h-9 cursor-pointer items-center gap-3">
        <UiCheckbox
          :model-value="config.grouping !== false"
          @update:model-value="(value) => setConfig({ grouping: value === true })"
        />
        <span>{{ $t('properties.number.grouping') }}</span>
      </label>
      <NumberLook :config="config as NumberConfig" @change="(patch) => setConfig({ ...patch })" />
    </template>

    <label v-if="property.type === 'date'" class="flex min-h-9 cursor-pointer items-center gap-3">
      <UiCheckbox
        :model-value="config.range === true"
        @update:model-value="(value) => setConfig({ range: value === true })"
      />
      <span>{{ $t('properties.range') }}</span>
    </label>

    <div v-if="hasOptions" class="ui-field">
      <span class="ui-label">{{ $t('properties.options') }}</span>
      <div v-for="(list, index) in lists" :key="index" class="mt-1">
        <div
          v-if="property.type === 'status'"
          class="mt-2 mb-1 text-meta font-medium tracking-[0.06em] text-muted uppercase"
        >
          {{ $t(`views.statusGroups.${GROUPS[index]}`) }}
        </div>
        <VueDraggable
          :model-value="list"
          handle=".drag-handle"
          :group="property.id"
          :animation="150"
          :force-fallback="true"
          :fallback-tolerance="5"
          ghost-class="opacity-30"
          class="min-h-2"
          @update:model-value="(value: LocalOption[]) => (lists[index] = value)"
          @start="dragging = true"
          @end="onDragEnd"
        >
          <div
            v-for="option in list"
            :key="option.id"
            class="flex min-h-9 items-center gap-1 pointer-coarse:min-h-11"
            :data-option="option.id"
            :data-testid="`option-${option.name}`"
          >
            <span class="drag-handle grid h-8 w-5 cursor-grab place-items-center text-faint">
              <GripVertical :size="16" />
            </span>
            <ColorSwatch
              :model-value="option.color"
              :label="$t('properties.optionColor', { name: option.name })"
              @update:model-value="(color) => update('option', option.id, { color })"
            />
            <input
              class="min-w-0 flex-1 bg-transparent py-1 outline-none focus:border-b focus:border-ink"
              :value="option.name"
              :aria-label="$t('properties.optionName')"
              maxlength="100"
              @input="(e) => renameOption(option, (e.target as HTMLInputElement).value)"
              @blur="optionSave.flush"
              @keydown.enter.prevent="optionSave.flush"
            />
            <button
              type="button"
              class="ui-icon-button size-8"
              :aria-label="$t('properties.deleteOption', { name: option.name })"
              :title="$t('properties.deleteOption', { name: option.name })"
              @click="removeOption(option)"
            >
              <X :size="15" />
            </button>
          </div>
        </VueDraggable>
        <button
          type="button"
          class="flex min-h-9 cursor-pointer items-center gap-2 ps-1 text-muted hover:text-ink"
          data-testid="add-option"
          @click="newOption(property.type === 'status' ? GROUPS[index]! : null)"
        >
          <Plus :size="16" />{{ $t('properties.addOption') }}
        </button>
      </div>
    </div>

    <div class="flex justify-start border-t border-line pt-4">
      <UiButton variant="danger" data-testid="delete-property" @click="remove">
        <Trash2 :size="16" />{{ $t('properties.deleteProperty') }}
      </UiButton>
    </div>
  </div>
</template>
