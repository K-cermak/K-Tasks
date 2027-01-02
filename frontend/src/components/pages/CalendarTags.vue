<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Plus } from '@lucide/vue'
import { storedEvents } from '@/composables/useCalendars'
import { splitTags, tagKey } from '@/widgets/calendar'

/**
 * The tags a calendar block is limited to, separated by commas. Once the block has events, the tags
 * found in them are offered.
 */
const props = defineProps<{ blockId?: string }>()
const text = defineModel<string>({ required: true })

const found = ref<string[]>([])
watch(
  () => props.blockId,
  async (id) => {
    const events = id ? await storedEvents(id) : []
    // A name with a comma in it cannot be written in the field.
    const names = events.flatMap((e) => e.tags ?? []).filter((name) => !name.includes(','))
    const byKey = new Map(names.map((name) => [tagKey(name), name]))
    found.value = [...byKey.values()].sort((a, b) => a.localeCompare(b))
  },
  { immediate: true },
)
const offered = computed(() => {
  const chosen = new Set(splitTags(text.value).map(tagKey))
  return found.value.filter((name) => !chosen.has(tagKey(name)))
})
function add(name: string): void {
  text.value = [...splitTags(text.value), name].join(', ')
}
</script>

<template>
  <div class="ui-field">
    <label class="ui-label" for="calendar-only-tags">{{ $t('pages.calendar.onlyTags') }}</label>
    <input
      id="calendar-only-tags"
      v-model="text"
      class="ui-input"
      type="text"
      autocapitalize="off"
      autocomplete="off"
      maxlength="500"
      :placeholder="$t('pages.calendar.tagsExample')"
      data-testid="calendar-only-tags"
    />
    <div v-if="offered.length" class="flex flex-wrap gap-1.5 pt-1">
      <button
        v-for="name in offered"
        :key="name"
        type="button"
        class="inline-flex max-w-full cursor-pointer items-center gap-1 border border-line px-1.5 py-0.5 text-label text-muted hover:text-ink pointer-coarse:py-2"
        data-testid="calendar-tag-offer"
        @click="add(name)"
      >
        <Plus :size="14" class="shrink-0" /><span class="truncate">{{ name }}</span>
      </button>
    </div>
  </div>
</template>
