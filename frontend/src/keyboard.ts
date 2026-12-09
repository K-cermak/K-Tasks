/** Marks the stand-in field, which a form may take the focus from as if nothing had it. */
export const KEYBOARD_PROXY = 'data-keyboard-proxy'

let returnTo: HTMLElement | null = null

/**
 * Raises the on-screen keyboard for a field that is not in the page yet. iOS opens it only for a
 * focus made during the tap itself, and the editor of a new note mounts a few ticks later, after
 * the route has changed. A stand-in field focused now brings the keyboard up, and it stays up when
 * the editor takes the focus over.
 */
export function holdKeyboard(): void {
  const active = document.activeElement
  returnTo = active instanceof HTMLElement && active !== document.body ? active : null
  const proxy = document.createElement('input')
  proxy.setAttribute(KEYBOARD_PROXY, '')
  proxy.setAttribute('aria-hidden', 'true')
  proxy.tabIndex = -1
  // Inside the viewport, or iOS scrolls to it; 16 px, or iOS zooms in on it. Set through the
  // CSSOM, which the Content Security Policy allows, unlike a style attribute.
  Object.assign(proxy.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '1px',
    height: '1px',
    padding: '0',
    border: '0',
    opacity: '0',
    fontSize: '16px',
    pointerEvents: 'none',
  })
  document.body.append(proxy)
  proxy.addEventListener('blur', () => proxy.remove(), { once: true })
  proxy.focus({ preventScroll: true })
  // Should the editor never take over, the keyboard does not stay up over the list.
  setTimeout(() => {
    if (!proxy.isConnected) return
    returnTo = null
    proxy.blur()
  }, 2000)
}

/**
 * Focuses what had the focus before holdKeyboard. A dialog that opened over the stand-in would
 * return the focus to it on closing, but it is gone by then. Says whether there was anything.
 */
export function restoreHeldFocus(): boolean {
  const target = returnTo
  returnTo = null
  if (!target?.isConnected) return false
  target.focus({ preventScroll: true })
  return true
}
