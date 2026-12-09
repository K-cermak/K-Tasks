import type { Router } from 'vue-router'

/**
 * Transient layers as history entries, so that the system Back closes the topmost one before it
 * navigates (SPEC 9, Other behaviour): the phone drawer, a selection, sheets, dialogs, the image
 * viewer. Each open layer has an entry with the same URL on top of its route's entry, marked with
 * the number of layers it stands for. Back lands on the entry below and closes the layer above it;
 * a layer closed another way takes its entry back out, so no dead entry is left to go back to.
 *
 * The router keeps its own state in history.state and copies unknown keys along, so an entry counts
 * as a layer's only while it is at the URL it was made for. A navigation that starts from a layer's
 * entry leaves that entry behind; Back skips such an entry. This module moves through the history one
 * step at a time, and the router waits before writing history until such a step has landed: a
 * pushState made while a traversal is on its way would be undone by it.
 */
export interface Layer {
  close: () => void
}

interface EntryState {
  layer?: number
  layerAt?: string
  current?: string
  position?: number
}

let router: Router | null = null
const stack: Layer[] = []
let queue: Promise<void> = Promise.resolve()
let moving: Promise<void> | null = null
let landed: (() => void) | null = null
let last = { position: 0, depth: 0 }

function entry(): EntryState {
  return (window.history.state ?? {}) as EntryState
}

/** How many layers the current entry stands for; 0 for a route's own entry. */
function depth(state = entry()): number {
  return state.layer && state.layerAt === state.current ? state.layer : 0
}

function remember(): void {
  const state = entry()
  last = { position: state.position ?? 0, depth: depth(state) }
}

/** Moves through the history without the router taking it for a navigation. */
function travel(delta: number): Promise<void> {
  moving = new Promise<void>((resolve) => {
    // A popstate that never comes must not hold everything up for good.
    const timer = setTimeout(arrive, 1000)
    function arrive(): void {
      clearTimeout(timer)
      landed = null
      moving = null
      remember()
      resolve()
    }
    landed = arrive
    router?.options.history.go(delta, false)
  })
  return moving
}

/**
 * Chrome skips history entries made without a user gesture when Back is pressed, and with them the
 * entry they were made from; a layer opened by a long-press, before the finger lifts, would have
 * one. Its entry waits for the next gesture.
 */
function gesture(): Promise<void> {
  if (navigator.userActivation?.isActive ?? true) return Promise.resolve()
  return new Promise((resolve) => {
    const events = ['pointerup', 'touchend', 'keydown', 'click'] as const
    const done = () => {
      clearTimeout(timer)
      for (const name of events) window.removeEventListener(name, done, true)
      setTimeout(resolve)
    }
    const timer = setTimeout(done, 3000)
    for (const name of events) window.addEventListener(name, done, true)
  })
}

/** Brings the layer entries in line with the open layers. */
async function reconcile(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve))
  if (depth() < stack.length) await gesture()
  const current = depth()
  if (current > stack.length) {
    await travel(stack.length - current)
    return
  }
  for (let layer = current + 1; layer <= stack.length; layer++) {
    const state = entry()
    window.history.pushState({ ...state, layer, layerAt: state.current }, '')
  }
  remember()
}

function schedule(): void {
  queue = queue.then(reconcile).catch(() => {})
}

function onPopState(): void {
  if (landed) {
    landed()
    return
  }
  const state = entry()
  const now = depth(state)
  if (now < stack.length) {
    for (const layer of stack.splice(now).reverse()) layer.close()
  } else if (now > stack.length) {
    // An entry left behind by a navigation that started from it: there is nothing to show there.
    const position = state.position ?? 0
    const back = position < last.position || (position === last.position && now < last.depth)
    if (back) void travel(stack.length - now)
    else window.history.forward()
    return
  }
  remember()
}

/** Called once by the router module, before the first navigation. */
export function installLayers(target: Router): void {
  router = target
  // A reload keeps the entry's state, but not the layers it stood for.
  if (entry().layer) window.history.replaceState({ ...entry(), layer: 0 }, '')
  window.addEventListener('popstate', onPopState)
  target.beforeResolve(async () => {
    if (moving) await moving
  })
  target.afterEach(() => {
    // Back onto an entry a navigation left behind: the router's own popstate listener comes first
    // and can finish before onPopState runs, which then needs the entry Back came from to tell
    // Back from Forward. Remembering the left-behind entry here made Back look like Forward.
    if (depth() > stack.length) return
    remember()
    if (stack.length > 0) schedule()
  })
}

export function openLayer(layer: Layer): void {
  if (stack.includes(layer)) return
  stack.push(layer)
  schedule()
}

/** For a layer that closed by itself; a layer closed by Back has already left the stack. */
export function closeLayer(layer: Layer): void {
  const index = stack.indexOf(layer)
  if (index < 0) return
  stack.splice(index, 1)
  schedule()
}

/** Resolves once the history has caught up with the layers, before the app moves through it itself. */
export async function layersSettled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve))
  await queue
}
