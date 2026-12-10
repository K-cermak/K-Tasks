import { useI18n } from 'vue-i18n'
import type { Upload } from '@/db/attachments'
import { ACCEPTED_TYPES, hashBlob, ImageError, processImage } from '@/images/process'
import { useInstanceStore } from '@/stores/instance'
import { useSnackbarStore } from '@/stores/snackbar'
import { useSyncStore } from '@/stores/sync'

/** Asks for files. Must be called from a user gesture, which the file dialog needs. */
export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.addEventListener('change', () => resolve([...(input.files ?? [])]))
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}

function extension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/**
 * Turns picked files into uploads (SPEC 9): images go through the processing of K-Notes, other
 * files are checked against the allowed types and the size limit, as the server will check them.
 * The files that cannot be used are reported once.
 */
export function useAttach() {
  const { t } = useI18n()
  const instance = useInstanceStore()
  const snackbar = useSnackbarStore()
  const sync = useSyncStore()

  const imageMb = () => instance.config?.max_image_mb ?? 10
  const fileMb = () => instance.config?.max_file_mb ?? 25
  const fileTypes = () => instance.config?.file_types ?? []

  async function prepare(files: File[], imagesOnly = false): Promise<Upload[]> {
    const ready: Upload[] = []
    let failed: string | null = null
    for (const file of files) {
      if (ACCEPTED_TYPES.includes(file.type)) {
        try {
          const image = await processImage(file, imageMb() * 1024 * 1024)
          ready.push({ kind: 'image', name: file.name, ...image })
        } catch (e) {
          if (!(e instanceof ImageError)) throw e
          failed = t(`images.${e.code}`, { mb: imageMb() })
        }
      } else if (imagesOnly || !fileTypes().includes(extension(file.name))) {
        failed = imagesOnly
          ? t('images.unsupported')
          : t('files.unsupported', { types: fileTypes().join(', ') })
      } else if (file.size > fileMb() * 1024 * 1024) {
        failed = t('files.tooLarge', { mb: fileMb() })
      } else {
        ready.push({
          kind: 'file',
          hash: await hashBlob(file),
          blob: file,
          mime: file.type || 'application/octet-stream',
          name: file.name.slice(0, 255),
          size: file.size,
          width: null,
          height: null,
        })
      }
    }
    if (failed) snackbar.show(failed)
    return ready
  }

  /** What the file dialog offers: images and the allowed types of other files. */
  function accept(imagesOnly = false): string {
    return [...ACCEPTED_TYPES, ...(imagesOnly ? [] : fileTypes().map((e) => `.${e}`))].join(',')
  }

  /** Picks files and prepares them; empty when the user is over the quota or picks nothing. */
  async function pick(imagesOnly = false): Promise<Upload[]> {
    if (!sync.hasRoom()) return []
    return prepare(await pickFiles(accept(imagesOnly), !imagesOnly), imagesOnly)
  }

  return { pick, prepare }
}
