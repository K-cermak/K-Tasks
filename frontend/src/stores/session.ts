import { defineStore } from 'pinia'
import { computed, ref, toRaw } from 'vue'
import { api, call, isFailure, type Me } from '@/api/client'
import type { components } from '@/api/schema'
import { i18n } from '@/i18n'
import {
  cachedProfile,
  rememberUser,
  storedUserId,
  unsentCount,
  wipeLocalData,
} from '@/db/identity'
import { getMeta, setMeta } from '@/db/meta'
import { db } from '@/db/schema'
import { useConfirmStore } from './confirm'

type ProfileUpdate = components['schemas']['ProfileUpdate']
type AccountDelete = components['schemas']['AccountDelete']
const PENDING_PROFILE = 'profilePatch'

export const useSessionStore = defineStore('session', () => {
  const user = ref<Me | null>(null)
  const loaded = ref(false)
  /** The server refused the session while local data stays usable; the user should sign in again. */
  const expired = ref(false)
  /** Started without the server, from the cached profile. */
  const offline = ref(false)
  /** Where the logo leads: the home page, or Today without one. */
  const homeRoute = computed(() =>
    user.value?.home_page_id
      ? { name: 'page', params: { id: user.value.home_page_id } }
      : { name: 'today' },
  )

  async function confirmLosingChanges(): Promise<boolean> {
    const count = await unsentCount(db)
    if (count === 0) return true
    const { t } = i18n.global
    return useConfirmStore().ask({
      title: t('session.unsentTitle'),
      message: t('session.unsentMessage', { count }, count),
      confirmLabel: t('session.discard'),
      danger: true,
    })
  }

  // What was changed here since the profile was last asked for.
  let changed: ProfileUpdate = {}

  /**
   * The server's profile under the changes made here: those still waiting to be sent, and those
   * sent while the answer was on its way, which it may not have yet.
   */
  async function fetchProfile(): Promise<Me> {
    changed = {}
    const me = await call(() => api.GET('/api/v1/me'))
    const pending = (await getMeta<ProfileUpdate>(db, PENDING_PROFILE)) ?? {}
    return { ...me, ...pending, ...changed } as Me
  }

  async function load(): Promise<void> {
    try {
      if (!(await signedIn(await fetchProfile()))) user.value = null
      offline.value = false
    } catch (e) {
      if (!isFailure(e)) throw e
      if (e.status === null) {
        // Offline the app opens straight into the local data (SPEC 5.6).
        user.value = (await cachedProfile(db)) ?? null
        offline.value = user.value !== null
      } else {
        user.value = null
      }
    }
    loaded.value = true
  }

  /**
   * For the first navigation: with a profile on this device, the app opens straight into the local
   * data and checks the session in the background, so a weak connection does not hold up the
   * start (SPEC 5.6). Without one it waits for the server.
   */
  async function start(): Promise<void> {
    const cached = await cachedProfile(db)
    if (!cached) return load()
    user.value = cached
    offline.value = true
    loaded.value = true
    void verify()
  }

  async function verify(): Promise<void> {
    try {
      if (!(await signedIn(await fetchProfile()))) user.value = null
      offline.value = false
    } catch (e) {
      if (!isFailure(e)) throw e
      // The local data stays usable, as after a 401 during sync; the user is asked to sign in.
      if (e.status === 401) expired.value = true
    }
  }

  /**
   * Adopts the account the server just signed in. Another user's local data is wiped first,
   * after a confirmation when it has unsent changes. Returns false if the user backed out.
   */
  async function signedIn(me: Me): Promise<boolean> {
    const stored = await storedUserId(db)
    if (stored && stored !== me.id) {
      if (!(await confirmLosingChanges())) {
        await call(() => api.POST('/api/v1/auth/logout')).catch(() => undefined)
        return false
      }
      await wipeLocalData(db)
    }
    await rememberUser(db, me)
    // Asks the browser not to evict the local data under storage pressure (SPEC 2).
    void navigator.storage?.persist?.().catch(() => false)
    user.value = me
    expired.value = false
    loaded.value = true
    return true
  }

  /** Signs out and wipes the local data. Returns false if the user kept their unsent changes. */
  async function logout(): Promise<boolean> {
    if (!(await confirmLosingChanges())) return false
    await call(() => api.POST('/api/v1/auth/logout')).catch((e: unknown) => {
      // An already invalid session is as good as signed out.
      if (!isFailure(e) || e.status !== 401) throw e
    })
    await wipeLocalData(db)
    user.value = null
    expired.value = false
    return true
  }

  /** Deletes the account on the server, then everything of it on this device. */
  async function deleteAccount(confirmation: AccountDelete): Promise<void> {
    await call(() => api.DELETE('/api/v1/me', { body: confirmation }))
    await wipeLocalData(db)
    user.value = null
    expired.value = false
  }

  /**
   * Applies a profile change at once and sends it to the server; offline it waits in the local
   * database and goes out with the next successful sync (SPEC 9, Visual design).
   */
  async function updateProfile(patch: ProfileUpdate): Promise<void> {
    if (!user.value) return
    changed = { ...changed, ...patch }
    // Stored before it is shown, so a reload right after the change cannot lose it.
    const pending = { ...((await getMeta<ProfileUpdate>(db, PENDING_PROFILE)) ?? {}), ...patch }
    await setMeta(db, PENDING_PROFILE, pending)
    // Plain all the way down: IndexedDB cannot store Vue's reactive proxies.
    const next = { ...toRaw(user.value), ...patch } as Me
    await rememberUser(db, next)
    user.value = next
    await sendProfile()
  }

  async function sendProfile(): Promise<void> {
    const pending = await getMeta<ProfileUpdate>(db, PENDING_PROFILE)
    if (!pending) return
    try {
      await call(() => api.PATCH('/api/v1/me', { body: pending }))
      await db.meta.delete(PENDING_PROFILE)
    } catch (e) {
      if (!isFailure(e)) throw e
      // Kept for the next attempt; a refused value is dropped so it does not block later changes.
      if (e.status !== null && e.status !== 401) await db.meta.delete(PENDING_PROFILE)
    }
  }

  return {
    user,
    loaded,
    expired,
    offline,
    homeRoute,
    load,
    start,
    signedIn,
    logout,
    deleteAccount,
    updateProfile,
    sendProfile,
  }
})
