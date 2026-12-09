import { createRouter, createWebHistory } from 'vue-router'
import { installLayers, layersSettled } from '@/history'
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

const Placeholder = () => import('@/views/PlaceholderView.vue')

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      // One shell for every screen inside the app; the screens change beside the drawer.
      path: '/',
      component: () => import('@/views/AppShell.vue'),
      children: [
        // The home page takes this place once pages exist (SPEC 7.8).
        { path: '', name: 'home', redirect: { name: 'today' } },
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
        // Pages are built in milestone 5.
        { path: 'page/:id', name: 'page', component: Placeholder },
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
      ],
    },
    {
      path: '/admin',
      name: 'admin',
      component: () => import('@/views/AdminView.vue'),
      meta: { admin: true },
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

/** Where to go after signing in: the page that sent the user to the login screen, if it is ours. */
export function afterSignIn(next: unknown): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/'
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
