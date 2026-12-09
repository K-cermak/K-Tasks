import { readonly, ref, type Ref } from 'vue'

// One list and one ref per query for the whole app: every note card asks the same few questions.
const shared = new Map<string, Readonly<Ref<boolean>>>()

/** Whether a media query matches, kept up to date. */
export function useMediaQuery(query: string): Readonly<Ref<boolean>> {
  let matches = shared.get(query)
  if (!matches) {
    const list = window.matchMedia(query)
    const value = ref(list.matches)
    list.addEventListener('change', (event) => (value.value = event.matches))
    matches = readonly(value)
    shared.set(query, matches)
  }
  return matches
}
