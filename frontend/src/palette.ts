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

/** A hue as the colour of text: on white it is mixed with the ink, to stay readable (WCAG AA). */
export function textColor(color: string): string {
  const hue = colorVar(color)
  return `light-dark(color-mix(in srgb, ${hue} 60%, var(--ink)), ${hue})`
}
