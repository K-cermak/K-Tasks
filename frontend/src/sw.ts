/// <reference lib="webworker" />
/**
 * The service worker (SPEC 15): the app shell is precached and serves every navigation. The API is
 * never cached: the data lives in IndexedDB, and responses are per user.
 */
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare const self: ServiceWorkerGlobalScope

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/captcha\.html/],
  }),
)

// The first worker takes over the page that installed it, so even the first visit, such as the
// first launch from the iOS Home Screen, works offline. An update still waits for "Reload".
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | undefined
  if (data?.type === 'SKIP_WAITING') void self.skipWaiting()
})
