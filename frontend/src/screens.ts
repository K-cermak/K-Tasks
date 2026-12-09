import type { Component } from 'vue'
import { Archive, CalendarDays, LayoutDashboard, Search, Star, Sun, Trash2 } from '@lucide/vue'

/** The fixed screens of the shell (SPEC 12), by route name, with their icon and title key. */
export const screens: Record<string, { icon: Component; title: string }> = {
  today: { icon: Sun, title: 'nav.today' },
  upcoming: { icon: CalendarDays, title: 'nav.upcoming' },
  starred: { icon: Star, title: 'nav.starred' },
  archive: { icon: Archive, title: 'nav.archive' },
  trash: { icon: Trash2, title: 'nav.trash' },
  search: { icon: Search, title: 'search.title' },
  page: { icon: LayoutDashboard, title: 'nav.pages' },
}
