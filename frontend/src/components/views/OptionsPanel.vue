<script setup lang="ts">
import type { ViewSettings } from '@/composables/useView'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'

/** The other settings of a view: done items shown, the title column of a table and the cards of a board or gallery (6.1). */
defineProps<{ view: ViewSettings }>()
const emit = defineEmits<{ update: [fields: Record<string, unknown>] }>()
</script>

<template>
  <div class="flex flex-col gap-2" data-testid="options-panel">
    <label class="flex min-h-9 cursor-pointer items-center gap-3">
      <UiCheckbox
        :model-value="view.show_done"
        data-testid="show-done"
        @update:model-value="(value) => emit('update', { show_done: value === true })"
      />
      {{ $t('views.options.showDone') }}
    </label>
    <label v-if="view.layout === 'table'" class="flex min-h-9 cursor-pointer items-center gap-3">
      <UiCheckbox
        :model-value="view.freeze_title !== false"
        data-testid="freeze-title"
        @update:model-value="(value) => emit('update', { freeze_title: value === true })"
      />
      {{ $t('views.options.freezeTitle') }}
    </label>
    <template v-if="view.layout === 'board' || view.layout === 'gallery'">
      <div class="ui-field">
        <span class="ui-label">{{ $t('views.options.cardSize') }}</span>
        <UiSegmented
          :model-value="view.card.size"
          :label="$t('views.options.cardSize')"
          :options="[
            { value: 'small', label: $t('views.options.sizes.small') },
            { value: 'medium', label: $t('views.options.sizes.medium') },
            { value: 'large', label: $t('views.options.sizes.large') },
          ]"
          @update:model-value="(size) => emit('update', { card: { ...view.card, size } })"
        />
      </div>
      <label class="flex min-h-9 cursor-pointer items-center gap-3">
        <UiCheckbox
          :model-value="view.card.cover"
          @update:model-value="
            (value) => emit('update', { card: { ...view.card, cover: value === true } })
          "
        />
        {{ $t('views.options.cover') }}
      </label>
    </template>
  </div>
</template>
