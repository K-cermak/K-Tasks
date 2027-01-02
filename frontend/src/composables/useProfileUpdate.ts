import { useI18n } from 'vue-i18n'
import type { components } from '@/api/schema'
import { applyLocale } from '@/i18n'
import { useSessionStore } from '@/stores/session'
import { useSnackbarStore } from '@/stores/snackbar'

export type ProfileUpdate = components['schemas']['ProfileUpdate']

/** Changes the profile from the settings and says it is saved. */
export function useProfileUpdate(): (patch: ProfileUpdate) => Promise<void> {
  const { t } = useI18n()
  const session = useSessionStore()
  const snackbar = useSnackbarStore()
  // Applied at once and kept on this device until the server has it, so it counts as saved offline too.
  return async (patch) => {
    await session.updateProfile(patch)
    // Otherwise the confirmation comes in the old language while the new one is still loading.
    if (patch.locale) await applyLocale(patch.locale)
    snackbar.show(t('common.saved'))
  }
}
