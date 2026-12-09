/**
 * For a dialog's open-auto-focus: focuses the field marked autofocus with the cursor at the end of
 * its text, where Reka would select the whole text, so a first keystroke does not replace a name
 * that was only to be looked at or touched up. Without such a field the dialog itself takes the
 * focus, so no close button shows a focus ring at once.
 */
export function focusAutofocusField(event: Event): void {
  const content = event.target as HTMLElement | null
  const field = content?.querySelector<HTMLElement>('[autofocus]')
  event.preventDefault()
  const target = field ?? content
  target?.focus({ preventScroll: true })
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return
  // The focus scope selects the text once more after this event; the cursor moves after it.
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return
    const end = target.value.length
    try {
      target.setSelectionRange(end, end)
    } catch {
      // Some input types (e-mail, number) have no selection to place.
    }
  })
}
