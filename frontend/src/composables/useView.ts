import { computed } from 'vue'
import { i18n } from '@/i18n'
import type { Calc } from '@/query/calc'
import { queryContext } from '@/query/context'
import type { Filter } from '@/query/filter'
import type { Grouping } from '@/query/group'
import type { Sort } from '@/query/sort'
import { evaluate } from '@/query/view'
import { useSessionStore } from '@/stores/session'
import { useToday, type DatasetData } from './useDataset'

export type Layout = 'list' | 'table' | 'board' | 'gallery'

/** The view fields of a dataset or a dataset block (SPEC 6.1), typed. */
export interface ViewSettings {
  layout: Layout
  filter: Filter | null
  sorts: Sort[]
  group: Grouping | null
  props: { id: string; width: number | null }[]
  calcs: Record<string, Calc>
  show_done: boolean
  done_last: boolean
  /** Missing in rows synced before the setting existed, which means on. */
  freeze_title?: boolean
  card: { size: 'small' | 'medium' | 'large'; cover: boolean }
}

export function viewOf(row: object): ViewSettings {
  return row as unknown as ViewSettings
}

/** A view evaluated over a dataset's items, again whenever either changes. */
export function useEvaluated(data: DatasetData, view: () => ViewSettings | undefined) {
  const session = useSessionStore()
  const today = useToday()
  const ctx = computed(() =>
    queryContext(data.properties.value, data.options.value, {
      today: today.value,
      weekStart: session.user?.week_start ?? 'monday',
      locale: i18n.global.locale.value,
    }),
  )
  const evaluated = computed(() => {
    const settings = view()
    return settings ? evaluate(data.items.value, settings, ctx.value) : null
  })
  return { ctx, evaluated, today }
}
