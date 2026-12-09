import type { Component } from 'vue'
import {
  Calendar,
  CircleCheck,
  CircleDot,
  CircleDotDashed,
  Clock3,
  ClockArrowUp,
  Hash,
  Link,
  Mail,
  Phone,
  SquareCheckBig,
  Star,
  Tags,
  TextCursorInput,
  Type,
} from '@lucide/vue'

/** The fourteen property types in the order the editor offers them (SPEC 4.3, 8.3). */
export const PROPERTY_TYPES = [
  'text',
  'number',
  'checkbox',
  'date',
  'select',
  'multi',
  'status',
  'rating',
  'url',
  'email',
  'phone',
  'created',
  'edited',
  'completed',
] as const

export type PropertyTypeName = (typeof PROPERTY_TYPES)[number]

export const TYPE_ICONS: Record<string, Component> = {
  title: TextCursorInput,
  text: Type,
  number: Hash,
  checkbox: SquareCheckBig,
  date: Calendar,
  select: CircleDot,
  multi: Tags,
  status: CircleDotDashed,
  rating: Star,
  url: Link,
  email: Mail,
  phone: Phone,
  created: Clock3,
  edited: ClockArrowUp,
  completed: CircleCheck,
}

/** Types whose values the system writes; a type change to or from them is not offered (5.5). */
export const SYSTEM_TYPES: ReadonlySet<string> = new Set(['created', 'edited', 'completed'])
