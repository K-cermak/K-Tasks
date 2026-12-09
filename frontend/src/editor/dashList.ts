import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'

// "- " and not a bare "-", so a line such as "-5 °C" is not taken for a list item.
const ITEM = /^(\s*)- /

/** The line around a position in a paragraph: lines inside one paragraph end at a hard break. */
function lineAround(paragraph: PmNode, offset: number): { start: number; end: number } {
  let start = 0
  let end = paragraph.content.size
  paragraph.forEach((child, childOffset) => {
    if (child.type.name !== 'hardBreak') return
    if (childOffset < offset) start = childOffset + child.nodeSize
    else end = Math.min(end, childOffset)
  })
  return { start, end }
}

/**
 * Plain-text lists, as the schema has no list nodes (SPEC 4.1): Enter on a line that starts with
 * "- " starts the next line with "- " too, and Enter on such a line with nothing after the dash
 * removes the dash, which ends the list.
 */
export const DashList = Extension.create({
  name: 'dashList',
  // Before the core keymap's Enter, which would only split the paragraph.
  priority: 1000,

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state
        const { $from } = selection
        if (!selection.empty || $from.parent.type.name !== 'paragraph') return false
        const { start, end } = lineAround($from.parent, $from.parentOffset)
        const line = $from.parent.textBetween(start, end)
        const prefix = ITEM.exec(line)?.[0]
        if (!prefix || $from.parentOffset - start < prefix.length) return false
        if (line.slice(prefix.length).trim() === '') {
          return editor.commands.deleteRange({
            from: $from.start() + start,
            to: $from.start() + end,
          })
        }
        return editor
          .chain()
          .splitBlock()
          .command(({ tr }) => {
            tr.insertText(prefix)
            return true
          })
          .run()
      },
    }
  },
})
