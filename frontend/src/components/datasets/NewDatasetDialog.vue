<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { DropdownMenuItem } from 'reka-ui'
import { Ellipsis, Pencil, Trash2 } from '@lucide/vue'
import { createDataset, planOf } from '@/db/datasets'
import { purge, update } from '@/db/repo'
import { db, type LocalDataset } from '@/db/schema'
import { TEMPLATES, currencyFor, plan, type Template } from '@/templates'
import { useConfirmStore } from '@/stores/confirm'
import { useLibraryStore } from '@/stores/library'
import { usePromptStore } from '@/stores/prompt'
import { useSessionStore } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import UiButton from '@/components/ui/UiButton.vue'
import UiMenu from '@/components/ui/UiMenu.vue'
import UiSheet from '@/components/ui/UiSheet.vue'
import { iconButton, menuItem } from '@/components/ui/menu'
import DatasetIcon from './DatasetIcon.vue'
import IconColorPicker from './IconColorPicker.vue'

/** New dataset: a name, an icon and colour, and a built-in or saved template (SPEC 8.2). */
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const router = useRouter()
const library = useLibraryStore()
const confirm = useConfirmStore()
const prompt = usePromptStore()
const session = useSessionStore()
const sync = useSyncStore()

const chosen = ref<string>('tasks')
const name = ref('')
const icon = ref('list-checks')
const color = ref('blue')
const busy = ref(false)

const templateName = (key: string) => t(`templates.${key}.name`)
const propertyNames = (template: Template) =>
  template.properties.map((p) => t(`templates.props.${p.key}`)).join(', ')

/** The property names of each saved template, for its tile. */
const saved = ref(new Map<string, string>())
watch(
  () => library.templates,
  async (templates) => {
    const names = new Map<string, string>()
    for (const template of templates) {
      const props = await db.properties.where('dataset_id').equals(template.id).sortBy('position')
      names.set(template.id, props.map((p) => p.name).join(', '))
    }
    saved.value = names
  },
  { immediate: true },
)

// The name follows the template until the user types one of their own.
let suggested = ''
function choose(key: string, value: { name: string; icon: string; color: string }): void {
  chosen.value = key
  if (name.value === suggested) name.value = value.name
  suggested = value.name
  icon.value = value.icon
  color.value = value.color
}
function chooseBuiltIn(template: Template): void {
  choose(template.key, {
    name: template.key === 'blank' ? '' : templateName(template.key),
    icon: template.icon,
    color: template.color,
  })
}

watch(open, (value) => {
  if (!value) return
  name.value = ''
  suggested = ''
  chooseBuiltIn(TEMPLATES[0]!)
})

const canCreate = computed(() => name.value.trim().length > 0 && !busy.value)

async function submit(): Promise<void> {
  if (!canCreate.value || !sync.hasRoom()) return
  busy.value = true
  try {
    const builtIn = TEMPLATES.find((tpl) => tpl.key === chosen.value)
    const structure = builtIn
      ? plan(
          builtIn,
          {
            name: templateName,
            property: (key) => t(`templates.props.${key}`),
            option: (key) => t(`templates.options.${key}`),
            minutes: t('templates.minutes'),
          },
          currencyFor(navigator.language),
        )
      : await planOf(chosen.value)
    const source = library.templates.find((tpl) => tpl.id === chosen.value)
    const id = await createDataset(
      {
        name: name.value.trim(),
        icon: icon.value,
        color: color.value,
        title_name: source?.title_name ?? '',
        default_reminders: source?.default_reminders ?? [],
        show_count: session.user?.new_dataset_count ?? true,
      },
      structure,
    )
    library.sections.expand('datasets')
    open.value = false
    await router.push({ name: 'dataset', params: { id } })
  } finally {
    busy.value = false
  }
}

async function rename(template: LocalDataset): Promise<void> {
  const value = await prompt.ask({
    title: t('datasets.renameTemplate'),
    label: t('datasets.name'),
    value: template.name,
    confirmLabel: t('common.save'),
  })
  if (value) await update('dataset', template.id, { name: value })
}

async function remove(template: LocalDataset): Promise<void> {
  const yes = await confirm.ask({
    title: t('datasets.deleteTemplateTitle', { name: template.name }),
    message: t('datasets.deleteTemplateMessage'),
    confirmLabel: t('datasets.deleteTemplate'),
    danger: true,
  })
  if (!yes) return
  if (chosen.value === template.id) chooseBuiltIn(TEMPLATES[0]!)
  await purge('dataset', template.id)
}

const tile =
  'flex min-h-[92px] cursor-pointer flex-col gap-1.5 border border-line p-3 text-start aria-checked:border-ink aria-checked:shadow-[inset_0_0_0_1px_var(--ink)]'
</script>

<template>
  <UiSheet v-model:open="open" :title="$t('datasets.new')">
    <form class="flex flex-col gap-5" data-testid="new-dataset" @submit.prevent="submit">
      <div class="flex items-center gap-2">
        <IconColorPicker v-model:icon="icon" v-model:color="color" />
        <input
          v-model="name"
          class="ui-input flex-1"
          :placeholder="$t('datasets.namePlaceholder')"
          :aria-label="$t('datasets.name')"
          maxlength="200"
          autofocus
          data-testid="dataset-name"
        />
      </div>
      <div class="ui-field">
        <span id="template-label" class="ui-label">{{ $t('datasets.template') }}</span>
        <div
          class="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2"
          role="radiogroup"
          aria-labelledby="template-label"
        >
          <button
            v-for="template in TEMPLATES"
            :key="template.key"
            type="button"
            role="radio"
            :aria-checked="chosen === template.key"
            :class="tile"
            :data-testid="`template-${template.key}`"
            @click="chooseBuiltIn(template)"
          >
            <span class="flex items-center gap-2 font-semibold">
              <DatasetIcon :icon="template.icon" :color="template.color" :size="18" />
              {{ templateName(template.key) }}
            </span>
            <span v-if="template.properties.length" class="text-meta leading-[1.45] text-muted">{{
              propertyNames(template)
            }}</span>
          </button>
        </div>
      </div>
      <div v-if="library.templates.length" class="ui-field">
        <span id="saved-label" class="ui-label">{{ $t('datasets.myTemplates') }}</span>
        <div
          class="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2"
          role="radiogroup"
          aria-labelledby="saved-label"
        >
          <div v-for="template in library.templates" :key="template.id" class="relative">
            <button
              type="button"
              role="radio"
              :aria-checked="chosen === template.id"
              :class="[tile, 'w-full pe-10']"
              @click="choose(template.id, template)"
            >
              <span class="flex items-center gap-2 font-semibold">
                <DatasetIcon :icon="template.icon" :color="template.color" :size="18" />
                {{ template.name }}
              </span>
              <span class="text-meta leading-[1.45] text-muted">{{ saved.get(template.id) }}</span>
            </button>
            <UiMenu
              :label="$t('datasets.templateMenu', { name: template.name })"
              :trigger-class="[iconButton, 'absolute end-1 top-1']"
            >
              <template #trigger><Ellipsis :size="16" /></template>
              <DropdownMenuItem :class="menuItem" @select="rename(template)">
                <Pencil :size="16" />{{ $t('datasets.rename') }}
              </DropdownMenuItem>
              <DropdownMenuItem :class="[menuItem, 'text-danger']" @select="remove(template)">
                <Trash2 :size="16" />{{ $t('datasets.deleteTemplate') }}
              </DropdownMenuItem>
            </UiMenu>
          </div>
        </div>
      </div>
      <div class="ui-dialog__actions">
        <UiButton @click="open = false">{{ $t('common.cancel') }}</UiButton>
        <UiButton
          type="submit"
          variant="primary"
          :disabled="!canCreate"
          :loading="busy"
          data-testid="create-dataset"
        >
          {{ $t('datasets.create') }}
        </UiButton>
      </div>
    </form>
  </UiSheet>
</template>
