/** The keys of the palette in styles/palette.css, for dataset and option colours (SPEC 12). */
export const PALETTE = [
  'red',
  'orange',
  'amber',
  'lime',
  'green',
  'teal',
  'cyan',
  'blue',
  'indigo',
  'violet',
  'pink',
  'brown',
  'graphite',
] as const

export type PaletteColor = (typeof PALETTE)[number]

export function colorVar(color: string): string {
  return `var(--hue-${color})`
}
