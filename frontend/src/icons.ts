/**
 * The icons a dataset, page or heading can have (SPEC 4.1): all of Lucide, keyed by Lucide's name.
 * The basic ones are part of the app; the full set (src/iconSet.json) loads once the picker opens
 * or an icon outside the basic ones is shown. Unknown keys (from a newer version) show the fallback.
 */
import { shallowRef, type Component } from 'vue'
import {
  Anchor,
  Apple,
  Archive,
  Baby,
  Banknote,
  Bell,
  Book,
  BookOpen,
  Bookmark,
  Briefcase,
  Brush,
  Bus,
  Calendar,
  Camera,
  Car,
  Cat,
  ChartLine,
  ChefHat,
  Clapperboard,
  ClipboardList,
  Clock,
  Coffee,
  CreditCard,
  Dog,
  Dumbbell,
  FileText,
  Film,
  Flag,
  Flame,
  Flower2,
  Folder,
  Fuel,
  Gamepad2,
  Gift,
  Globe,
  GraduationCap,
  Hammer,
  Headphones,
  Heart,
  Hospital,
  Hourglass,
  House,
  Inbox,
  Kanban,
  Key,
  Layers,
  LayoutDashboard,
  Leaf,
  Lightbulb,
  ListChecks,
  ListTodo,
  Mail,
  Map as MapIcon,
  MessageCircle,
  Moon,
  Mountain,
  Notebook,
  Package,
  Palette,
  PenTool,
  Phone,
  PiggyBank,
  Pill,
  Pizza,
  Plane,
  Popcorn,
  Receipt,
  Rocket,
  School,
  Sheet,
  Ship,
  ShoppingBag,
  ShoppingCart,
  Snowflake,
  Sparkles,
  Sprout,
  SquareDashed,
  Star,
  Stethoscope,
  Sun,
  Tag,
  Target,
  Tent,
  TrainFront,
  TreePine,
  Trophy,
  Tv,
  Umbrella,
  User,
  Users,
  Utensils,
  Wallet,
  Wine,
  Wrench,
  Zap,
  createLucideIcon,
} from '@lucide/vue'

export const ICONS: Record<string, Component> = {
  'list-checks': ListChecks,
  'list-todo': ListTodo,
  'clipboard-list': ClipboardList,
  kanban: Kanban,
  sheet: Sheet,
  'layout-dashboard': LayoutDashboard,
  flag: Flag,
  star: Star,
  bookmark: Bookmark,
  heart: Heart,
  'shopping-cart': ShoppingCart,
  'shopping-bag': ShoppingBag,
  gift: Gift,
  package: Package,
  tag: Tag,
  'book-open': BookOpen,
  book: Book,
  notebook: Notebook,
  'file-text': FileText,
  folder: Folder,
  film: Film,
  clapperboard: Clapperboard,
  popcorn: Popcorn,
  tv: Tv,
  headphones: Headphones,
  'gamepad-2': Gamepad2,
  camera: Camera,
  palette: Palette,
  brush: Brush,
  'pen-tool': PenTool,
  'chef-hat': ChefHat,
  utensils: Utensils,
  coffee: Coffee,
  pizza: Pizza,
  apple: Apple,
  wine: Wine,
  rocket: Rocket,
  target: Target,
  trophy: Trophy,
  lightbulb: Lightbulb,
  sparkles: Sparkles,
  zap: Zap,
  briefcase: Briefcase,
  'graduation-cap': GraduationCap,
  school: School,
  wallet: Wallet,
  'piggy-bank': PiggyBank,
  banknote: Banknote,
  'credit-card': CreditCard,
  receipt: Receipt,
  'chart-line': ChartLine,
  house: House,
  key: Key,
  wrench: Wrench,
  hammer: Hammer,
  leaf: Leaf,
  sprout: Sprout,
  'flower-2': Flower2,
  'tree-pine': TreePine,
  dog: Dog,
  cat: Cat,
  baby: Baby,
  users: Users,
  user: User,
  dumbbell: Dumbbell,
  pill: Pill,
  stethoscope: Stethoscope,
  hospital: Hospital,
  plane: Plane,
  car: Car,
  'train-front': TrainFront,
  bus: Bus,
  ship: Ship,
  anchor: Anchor,
  fuel: Fuel,
  map: MapIcon,
  globe: Globe,
  mountain: Mountain,
  tent: Tent,
  sun: Sun,
  moon: Moon,
  flame: Flame,
  snowflake: Snowflake,
  umbrella: Umbrella,
  calendar: Calendar,
  clock: Clock,
  hourglass: Hourglass,
  bell: Bell,
  mail: Mail,
  phone: Phone,
  'message-circle': MessageCircle,
  inbox: Inbox,
  archive: Archive,
  layers: Layers,
  'square-dashed': SquareDashed,
}

/** The categories of the picker, in its order; scripts/iconSet.ts sorts Lucide's own into them. */
export const ICON_CATEGORIES = [
  'home',
  'food',
  'shopping',
  'travel',
  'sports',
  'nature',
  'health',
  'science',
  'people',
  'communication',
  'time',
  'media',
  'files',
  'technology',
  'text',
  'shapes',
] as const
export type IconCategory = (typeof ICON_CATEGORIES)[number]

export interface IconEntry {
  key: string
  component: Component
  categories: IconCategory[]
  /** English keywords, separated by spaces. */
  tags: string
}

type IconSet = Record<
  string,
  Pick<IconEntry, 'categories' | 'tags'> & { node: [string, Record<string, string>][] }
>

/** Every icon by its key, or null until the full set has loaded. */
export const allIcons = shallowRef<Map<string, IconEntry> | null>(null)
const failed = shallowRef(false)
let loading: Promise<void> | null = null

/** Loads the full set; after a failure, such as offline without the app installed, it may be called again. */
export function loadIcons(): Promise<void> {
  // As raw text: TypeScript would otherwise infer a type with thousands of members from the JSON.
  loading ??= import('./iconSet.json?raw').then(
    ({ default: text }) => {
      allIcons.value = new Map(
        Object.entries(JSON.parse(text) as IconSet).map(([key, { categories, tags, node }]) => [
          key,
          { key, categories, tags, component: ICONS[key] ?? createLucideIcon(key, node) },
        ]),
      )
    },
    () => {
      loading = null
      failed.value = true
    },
  )
  return loading
}

/** Holds the place of an icon that is still loading, so the fallback does not flash before it. */
const Blank = createLucideIcon('blank', [])

export function iconFor(key: string, fallback = 'list-checks'): Component {
  const basic = ICONS[key]
  if (basic) return basic
  if (key && !allIcons.value && !failed.value) {
    void loadIcons()
    return Blank
  }
  return allIcons.value?.get(key)?.component ?? ICONS[fallback]!
}
