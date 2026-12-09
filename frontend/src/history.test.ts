import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createRouter, createWebHistory, type Router } from 'vue-router'
import { closeLayer, installLayers, layersSettled, openLayer, type Layer } from './history'

let router: Router

function layerCount(): number {
  return (window.history.state as { layer?: number } | null)?.layer ?? 0
}

/** Goes back as the system Back does and waits until the router and the layers have caught up. */
async function back(): Promise<void> {
  const popped = new Promise((resolve) =>
    window.addEventListener('popstate', resolve, { once: true }),
  )
  window.history.back()
  await popped
  await layersSettled()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await layersSettled()
}

function layer(): Layer & { close: ReturnType<typeof vi.fn> } {
  const close = vi.fn(() => closeLayer(self))
  const self = { close }
  return self
}

beforeAll(async () => {
  const page = { render: () => null }
  router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: '/', component: page },
      { path: '/other', component: page },
    ],
  })
  // A browser runs the microtasks queued by each popstate listener before calling the next, so the
  // router's navigation can be over before the layers' own listener runs; jsdom calls them back to
  // back. Delaying that listener gives the browser's order.
  const add = window.addEventListener.bind(window)
  const spy = vi
    .spyOn(window, 'addEventListener')
    .mockImplementation((type: string, listener: EventListenerOrEventListenerObject | null) => {
      const call = (event: Event) =>
        typeof listener === 'function' ? listener(event) : listener?.handleEvent(event)
      add(type, type === 'popstate' ? (event) => setTimeout(() => call(event)) : call)
    })
  installLayers(router)
  spy.mockRestore()
  await router.push('/')
  await router.isReady()
})

describe('layers in the history', () => {
  it('closes the topmost of two layers on Back, then the one below', async () => {
    const lower = layer()
    const upper = layer()
    openLayer(lower)
    openLayer(upper)
    await layersSettled()
    expect(layerCount()).toBe(2)

    await back()
    expect(upper.close).toHaveBeenCalledOnce()
    expect(lower.close).not.toHaveBeenCalled()
    expect(layerCount()).toBe(1)

    await back()
    expect(lower.close).toHaveBeenCalledOnce()
    expect(layerCount()).toBe(0)
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('takes the entry of a layer closed another way back out', async () => {
    await router.push('/other')
    const sheet = layer()
    openLayer(sheet)
    await layersSettled()
    expect(layerCount()).toBe(1)
    closeLayer(sheet)
    await layersSettled()
    expect(layerCount()).toBe(0)
    expect(sheet.close).not.toHaveBeenCalled()

    // One Back leaves the page the layer was on.
    await back()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('skips the entry of a layer that a navigation left behind', async () => {
    const drawer = layer()
    openLayer(drawer)
    await layersSettled()
    // A link in the drawer: it closes as the navigation starts from its entry.
    closeLayer(drawer)
    await router.push('/other')
    await layersSettled()
    expect(router.currentRoute.value.path).toBe('/other')

    await back()
    expect(router.currentRoute.value.path).toBe('/')
    expect(layerCount()).toBe(0)
  })
})
