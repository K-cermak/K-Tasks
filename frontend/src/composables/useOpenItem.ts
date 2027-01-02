import { useRoute, useRouter } from 'vue-router'

/**
 * Opens an item in the detail panel (SPEC 8.4). While one is open, the next takes its place in the
 * history too, so closing the panel or Back always closes it, however many were opened.
 */
export function useOpenItem(): (id: string) => void {
  const route = useRoute()
  const router = useRouter()
  return (id) => {
    const to = { query: { ...route.query, item: id } }
    void (route.query.item ? router.replace(to) : router.push(to))
  }
}
