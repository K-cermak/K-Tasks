<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Download, FileText, Paperclip, X } from '@lucide/vue'
import { useAttach } from '@/composables/useAttach'
import { useLiveQuery } from '@/composables/useLiveQuery'
import { attach, itemAttachments } from '@/db/attachments'
import { purge } from '@/db/repo'
import { db, type LocalAttachment } from '@/db/schema'
import { formatBytes } from '@/format'
import { useSnackbarStore } from '@/stores/snackbar'
import { useSyncStore } from '@/stores/sync'
import ImageViewer from '@/components/images/ImageViewer.vue'
import StoredImage from '@/components/images/StoredImage.vue'

/**
 * An item's images and files (SPEC 9). Images show as thumbnails that open the viewer; a file is
 * downloaded to this device when first opened and then saved, never shown inside the app.
 */
const props = defineProps<{ itemId: string; readonly: boolean }>()

const { t } = useI18n()
const snackbar = useSnackbarStore()
const sync = useSyncStore()
const { pick } = useAttach()

const attachments = useLiveQuery(
  () => itemAttachments(props.itemId),
  [],
  () => props.itemId,
)
const images = computed(() =>
  attachments.value
    .filter((a) => a.kind === 'image')
    .map((a) => ({ ...a, width: a.width ?? 1, height: a.height ?? 1 })),
)
const files = computed(() => attachments.value.filter((a) => a.kind === 'file'))
const viewing = ref<number | null>(null)
const opening = ref<string | null>(null)

async function add(): Promise<void> {
  await attach(props.itemId, await pick())
}

async function open(file: LocalAttachment): Promise<void> {
  opening.value = file.id
  try {
    if (!(await db.blobs.get(file.blob_hash))) await sync.downloadBlob(file.blob_hash)
  } catch {
    // Offline or the server is unreachable; reported below like a missing file.
  } finally {
    opening.value = null
  }
  const stored = await db.blobs.get(file.blob_hash)
  if (!stored) {
    snackbar.show(t('files.unavailable'))
    return
  }
  const url = URL.createObjectURL(stored.blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  // The browser has started the download by then; revoking at once can cancel it in some.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

const remove = (id: string) => purge('attachment', id)

const removeButton =
  'ui-hit grid size-8 shrink-0 cursor-pointer place-items-center text-muted hover:text-ink'
</script>

<template>
  <section class="border-t border-line px-5 py-3.5" data-testid="attachments">
    <div class="mb-2 flex min-h-8 items-center justify-between gap-2">
      <h3 class="text-label font-medium text-muted">{{ $t('files.title') }}</h3>
      <button
        v-if="!readonly"
        type="button"
        class="ui-button ui-button--ghost ui-button--sm"
        data-testid="attach"
        @click="add"
      >
        <Paperclip :size="15" />{{ $t('files.add') }}
      </button>
    </div>
    <div v-if="images.length" class="mb-2 flex flex-wrap gap-2">
      <div
        v-for="(image, index) in images"
        :key="image.id"
        class="group/image relative h-[72px] w-24 border border-line"
        data-testid="attachment-image"
      >
        <StoredImage
          :hash="image.blob_hash"
          :width="image.width"
          :height="image.height"
          fill
          class="size-full"
          :open-label="image.name || $t('images.viewer')"
          @open="viewing = index"
        />
        <button
          v-if="!readonly"
          type="button"
          class="ui-hit absolute top-0.5 right-0.5 grid size-7 cursor-pointer place-items-center bg-[color-mix(in_srgb,var(--bg)_85%,transparent)] text-ink opacity-0 transition-opacity duration-150 group-focus-within/image:opacity-100 group-hover/image:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
          :aria-label="$t('images.remove')"
          :title="$t('images.remove')"
          @click="remove(image.id)"
        >
          <X :size="14" />
        </button>
      </div>
    </div>
    <div
      v-for="file in files"
      :key="file.id"
      class="mb-1.5 flex min-h-10 items-center border border-line"
      data-testid="attachment-file"
    >
      <button
        type="button"
        class="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2.5 text-start hover:bg-[color-mix(in_srgb,var(--ink)_4%,transparent)]"
        :title="$t('files.open', { name: file.name })"
        :disabled="opening === file.id"
        @click="open(file)"
      >
        <FileText :size="16" class="shrink-0 text-muted" />
        <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
        <span class="ui-meta shrink-0 tabular-nums">{{ formatBytes(file.size) }}</span>
        <Download :size="16" class="shrink-0 text-muted" />
      </button>
      <button
        v-if="!readonly"
        type="button"
        :class="removeButton"
        :aria-label="$t('files.remove', { name: file.name })"
        :title="$t('files.remove', { name: file.name })"
        @click="remove(file.id)"
      >
        <X :size="16" />
      </button>
    </div>
    <p v-if="!attachments.length" class="ui-meta">{{ $t('files.empty') }}</p>
    <ImageViewer v-model:index="viewing" :images="images" />
  </section>
</template>
