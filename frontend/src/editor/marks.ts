import { Mark, mergeAttributes } from '@tiptap/core'
import { validUrl } from '@/db/values'
import { PALETTE, colorVar, textColor } from '@/palette'

/** The marks of SPEC 4.5 that the packages of Tiptap do not have in the form it stores. */

export const Strike = Mark.create({
  name: 'strike',
  parseHTML: () => [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }],
  renderHTML: ({ HTMLAttributes }) => ['s', HTMLAttributes, 0],
  addKeyboardShortcuts() {
    return { 'Mod-Shift-s': () => this.editor.commands.toggleMark(this.name) }
  },
})

/** A mark holding a key of the palette; colours of pasted text are not taken over. */
function colorMark(name: string, tag: string, style: (color: string) => string) {
  return Mark.create({
    name,
    addAttributes: () => ({
      color: {
        default: PALETTE[0],
        parseHTML: (element: HTMLElement) => element.getAttribute(`data-${tag}`),
        renderHTML: (attributes: Record<string, unknown>) => ({
          [`data-${tag}`]: attributes.color as string,
          style: style(attributes.color as string),
        }),
      },
    }),
    parseHTML: () => [
      {
        tag: `${tag}[data-${tag}]`,
        getAttrs: (element: HTMLElement) =>
          (PALETTE as readonly string[]).includes(element.getAttribute(`data-${tag}`) ?? '') &&
          null,
      },
    ],
    renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
  })
}

export const TextColor = colorMark('textColor', 'span', (c) => `color: ${textColor(c)}`)
export const Highlight = colorMark(
  'highlight',
  'mark',
  (c) => `background: color-mix(in srgb, ${colorVar(c)} 24%, transparent)`,
)

export const Link = Mark.create({
  name: 'link',
  // Typing after a link goes on as plain text.
  inclusive: false,
  addAttributes: () => ({ href: { default: null } }),
  parseHTML: () => [
    {
      tag: 'a[href]',
      // The server refuses a document with any other address.
      getAttrs: (element: HTMLElement) => validUrl(element.getAttribute('href') ?? '') && null,
    },
  ],
  renderHTML: ({ HTMLAttributes }) => [
    'a',
    mergeAttributes(HTMLAttributes, {
      target: '_blank',
      rel: 'noopener noreferrer',
      class: 'rich-link',
    }),
    0,
  ],
})
