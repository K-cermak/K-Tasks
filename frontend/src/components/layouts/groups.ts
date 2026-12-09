/** How the groups of a view read, and the value a new item in a group gets (SPEC 6.1, 6.6). */
import { i18n } from '@/i18n'
import { formatDate } from '@/display'
import type { LocalOption, LocalProperty } from '@/db/schema'
import { NO_VALUE, type Grouping } from '@/query/group'

export interface GroupLabel {
  name: string
  /** An option's colour, shown as a chip. */
  color?: string
}

function monthName(key: string): string {
  const [y, m] = key.split('-').map(Number) as [number, number]
  return new Intl.DateTimeFormat(i18n.global.locale.value, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)))
}

export function groupLabel(
  key: string,
  grouping: Grouping,
  property: LocalProperty | undefined,
  options: Map<string, LocalOption>,
  today: string,
): GroupLabel {
  const { t } = i18n.global
  if (key === NO_VALUE) return { name: t('views.noValue') }
  const option = options.get(key)
  if (option) return { name: option.name, color: option.color }
  const type = property?.type
  if (type === 'status') return { name: t(`views.statusGroups.${key}`) }
  if (type === 'checkbox')
    return { name: t(key === 'checked' ? 'views.checked' : 'views.unchecked') }
  if (type === 'rating') return { name: t('values.rating', { n: key }) }
  if (grouping.by === 'due') return { name: t(`views.due.${key}`) }
  if (grouping.by === 'week')
    return { name: t('views.weekOf', { date: formatDate(key, today, false) }) }
  if (grouping.by === 'month') return { name: monthName(key) }
  if (grouping.by === 'year') return { name: key }
  return { name: formatDate(key, today) }
}

/** The values an item added to a group gets, so it lands in that group. */
export function groupValues(
  key: string,
  grouping: Grouping | null,
  property: LocalProperty | undefined,
  options: LocalOption[],
): Record<string, unknown> {
  if (!grouping || !property || key === NO_VALUE || key === '') return {}
  switch (property.type) {
    case 'select':
      return { [property.id]: key }
    case 'status': {
      if (grouping.by === 'option') return { [property.id]: key }
      const first = options.find((o) => o.property_id === property.id && o.group === key)
      return first ? { [property.id]: first.id } : {}
    }
    case 'multi':
      return { [property.id]: [key] }
    case 'checkbox':
      return key === 'checked' ? { [property.id]: true } : {}
    case 'rating':
      return { [property.id]: Number(key) }
    case 'date':
      return grouping.by === 'day' ? { [property.id]: { start: key } } : {}
    default:
      return {}
  }
}
