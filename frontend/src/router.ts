import { createRouter, createWebHistory } from 'vue-router'
import { installLayers, layersSettled } from '@/history'
import { i18n } from '@/i18n'
import { useSnackbarStore } from '@/stores/snackbar'
import { useInstanceStore } from '@/stores/instance'
import { useSessionStore } from '@/stores/session'

declare module 'vue-router' {
  interface RouteMeta {
    /** Reachable without signing in. */
    public?: boolean
    /** Only for visitors who are not signed in; signed-in users go home. */
    guestOnly?: boolean
    admin?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      // One shell for every screen inside the app; the screens change beside the drawer.
      path: '/',
      component: () => import('@/views/AppShell.vue'),
      children: [
        // What the profile says to start with, by default the place last opened (SPEC 7.8).
        // Decided once the session is known, after the guard below has loaded it.
        {
          path: '',
          name: 'home',
          component: () => import('@/views/CrossView.vue'),
          beforeEnter: () => startPlace(),
        },
        { path: 'today', name: 'today', component: () => import('@/views/CrossView.vue') },
        { path: 'upcoming', name: 'upcoming', component: () => import('@/views/CrossView.vue') },
        { path: 'starred', name: 'starred', component: () => import('@/views/CrossView.vue') },
        { path: 'archive', name: 'archive', component: () => import('@/views/ArchiveView.vue') },
        { path: 'trash', name: 'trash', component: () => import('@/views/TrashView.vue') },
        {
          path: 'dataset/:id',
          name: 'dataset',
          component: () => import('@/views/DatasetView.vue'),
        },
        { path: 'page/:id', name: 'page', component: () => import('@/views/PageView.vue') },
        { path: 'search', name: 'search', component: () => import('@/views/SearchView.vue') },
      ],
    },
    {
      path: '/setup',
      name: 'setup',
      component: () => import('@/views/auth/SetupView.vue'),
      meta: { public: true },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/auth/LoginView.vue'),
      meta: { public: true, guestOnly: true },
    },
    {
      path: '/register',
      name: 'register',
      component: () => import('@/views/auth/RegisterView.vue'),
      meta: { public: true, guestOnly: true },
    },
    {
      path: '/invite/:token',
      name: 'invite',
      component: () => import('@/views/auth/InviteView.vue'),
      meta: { public: true },
    },
    {
      path: '/reset/:token',
      name: 'reset',
      component: () => import('@/views/auth/ResetView.vue'),
      meta: { public: true },
    },
    {
      path: '/settings',
      component: () => import('@/views/SettingsView.vue'),
      children: [
        { path: '', redirect: '/settings/profile' },
        {
          path: 'profile',
          name: 'settings-profile',
          component: () => import('@/views/settings/ProfileSettings.vue'),
        },
        {
          path: 'preferences',
          name: 'settings-preferences',
          component: () => import('@/views/settings/PreferencesSettings.vue'),
        },
        {
          path: 'security',
          name: 'settings-security',
          component: () => import('@/views/settings/SecuritySettings.vue'),
        },
        {
          path: 'tokens',
          name: 'settings-tokens',
          component: () => import('@/views/settings/TokenSettings.vue'),
        },
        {
          path: 'storage',
          name: 'settings-storage',
          component: () => import('@/views/settings/StorageSettings.vue'),
        },
        {
          path: 'device',
          name: 'settings-device',
          component: () => import('@/views/settings/DeviceSettings.vue'),
        },
        {
          path: 'about',
          name: 'settings-about',
          component: () => import('@/views/settings/AboutSettings.vue'),
        },
      ],
    },
    {
      path: '/admin',
      component: () => import('@/views/AdminView.vue'),
      meta: { admin: true },
      children: [
        { path: '', redirect: '/admin/users' },
        {
          path: 'users',
          name: 'admin-users',
          component: () => import('@/views/admin/AdminUsers.vue'),
        },
        {
          path: 'sign-in',
          name: 'admin-sign-in',
          component: () => import('@/views/admin/AdminSignIn.vue'),
        },
        {
          path: 'limits',
          name: 'admin-limits',
          component: () => import('@/views/admin/AdminLimits.vue'),
        },
        {
          path: 'email',
          name: 'admin-email',
          component: () => import('@/views/admin/AdminEmail.vue'),
        },
        {
          path: 'instance',
          name: 'admin-instance',
          component: () => import('@/views/admin/AdminInstance.vue'),
        },
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/views/NotFoundView.vue'),
      meta: { public: true },
    },
  ],
})

installLayers(router)

// The screens load on demand. On a first visit the service worker has not cached them yet, so a
// screen not opened before could not open offline: fetching them once the app is idle keeps them
// all at hand, and a screen that still fails says why instead of the click doing nothing.
function prefetchScreens(): void {
  for (const record of router.getRoutes()) {
    if (record.meta.public || record.meta.admin) continue
    const load = record.components?.default
    // A lazy route's component is a loader without parameters.
    if (typeof load === 'function' && load.length === 0) {
      void (load as () => Promise<unknown>)().catch(() => {})
    }
  }
}
void router.isReady().then(() => {
  if ('requestIdleCallback' in window) requestIdleCallback(prefetchScreens, { timeout: 5000 })
  else setTimeout(prefetchScreens, 2000)
})
router.onError((error: unknown) => {
  // The browsers word it differently, but each mentions the module that failed to load.
  if (error instanceof TypeError && /module/i.test(error.message)) {
    useSnackbarStore().show(i18n.global.t('nav.offlineScreen'))
  } else {
    // With a handler set the router no longer reports errors itself.
    console.error(error)
  }
})

const LAST_PLACE = 'last-place'
const PLACES = new Set(['today', 'upcoming', 'starred', 'dataset', 'page', 'archive', 'trash'])

function startPlace(): string {
  const user = useSessionStore().user
  // A profile cached before the setting existed has none.
  const start = user?.start_screen ?? 'last'
  if (start === 'last') {
    try {
      const last = localStorage.getItem(LAST_PLACE)
      if (last) return last
    } catch {
      // Unavailable storage: the home page then.
    }
  } else if (start !== 'home') return `/${start}`
  const home = user?.home_page_id
  return home ? `/page/${home}` : '/today'
}

router.afterEach((to) => {
  if (!PLACES.has(String(to.name))) return
  try {
    localStorage.setItem(LAST_PLACE, to.path)
  } catch {
    // Only means the place is not remembered.
  }
})

router.beforeEach(async (to) => {
  const instance = useInstanceStore()
  const session = useSessionStore()
  if (!instance.config) await instance.start()
  // Offline on the very first visit there is no cached configuration to decide anything with.
  if (!instance.config) return true

  if (instance.config.setup_required) {
    return to.name === 'setup' ? true : { name: 'setup' }
  }
  if (!session.loaded) await session.start()
  if (to.name === 'setup') return { name: session.user ? 'home' : 'login' }
  if (to.meta.guestOnly && session.user && !session.expired) return { name: 'home' }
  if (!to.meta.public && !session.user) {
    // The address typed, not the screen the home page redirected it to.
    const path = to.redirectedFrom?.fullPath ?? to.fullPath
    return { name: 'login', query: path === '/' ? {} : { next: path } }
  }
  if (to.meta.admin && !session.user?.is_admin) return { name: 'home' }
  return true
})

/**
 * Whether a redirect target stays on this site. Browsers read a backslash as a slash and drop tabs
 * and newlines, so "/\evil.test" would leave it.
 */
export function isLocalPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    ![...value].some((c) => c === '\\' || c < ' ' || c === '\x7f')
  )
}

/** Where to go after signing in: the page that sent the user to the login screen, if it is ours. */
export function afterSignIn(next: unknown): string {
  return isLocalPath(next) ? next : '/'
}

/**
 * Back to the page the user came from inside the app, so the page being left does not stay in the
 * history to come back to; a page opened directly goes to `fallback` instead.
 */
export async function goBack(fallback: string): Promise<void> {
  // A layer closing on the way out (a sheet, a confirmation) first takes its own entry back.
  await layersSettled()
  if (window.history.state?.back) router.back()
  else await router.replace(fallback)
}
