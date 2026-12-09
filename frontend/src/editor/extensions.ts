import { Extension, type Extensions } from '@tiptap/core'
import Bold from '@tiptap/extension-bold'
import Document from '@tiptap/extension-document'
import HardBreak from '@tiptap/extension-hard-break'
import Heading from '@tiptap/extension-heading'
import Italic from '@tiptap/extension-italic'
import { BulletList, ListItem, ListKeymap, OrderedList } from '@tiptap/extension-list'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import Underline from '@tiptap/extension-underline'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import type { Node as PmNode } from '@tiptap/pm/model'
import { MAX_LIST_DEPTH } from '@/db/richtext'

const LISTS = new Set(['bulletList', 'orderedList'])

/** How many lists deep a node's own content goes. */
function nestedDepth(node: PmNode): number {
  let depth = 0
  node.forEach((child) => {
    depth = Math.max(depth, (LISTS.has(child.type.name) ? 1 : 0) + nestedDepth(child))
  })
  return depth
}

/** Tab does not nest a list item beyond the three levels the server accepts (SPEC 4.5). */
const ListDepth = Extension.create({
  name: 'listDepth',
  // Ahead of the list item's own Tab.
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Tab: ({ editor }) => {
        const { $from } = editor.state.selection
        let lists = 0
        let item: PmNode | null = null
        for (let d = $from.depth; d > 0; d--) {
          const node = $from.node(d)
          if (LISTS.has(node.type.name)) lists += 1
          if (!item && node.type.name === 'listItem') item = node
        }
        if (!item) return false
        // Swallowed rather than passed on, so Tab never leaves the notes for the next field.
        return lists + 1 + nestedDepth(item) > MAX_LIST_DEPTH ||
          !editor.can().sinkListItem('listItem')
          ? true
          : false
      },
    }
  },
})

/**
 * Exactly the schema the server accepts (SPEC 4.5): K-Notes' text plus lists whose items are a
 * paragraph and at most one nested list, and ordered lists with only a start. Pasted content
 * outside it is reduced to these nodes by ProseMirror's schema.
 */
export function noteExtensions(placeholder: string): Extensions {
  return [
    Document,
    Paragraph,
    Text,
    Heading.configure({ levels: [1, 2] }),
    HardBreak,
    Bold,
    Italic,
    Underline,
    BulletList,
    OrderedList.extend({
      addAttributes() {
        const parent = this.parent?.() as { start?: object } | undefined
        return { start: parent?.start ?? { default: 1 } }
      },
    }),
    ListItem.extend({ content: 'paragraph (bulletList | orderedList)?' }),
    ListKeymap,
    ListDepth,
    UndoRedo,
    Placeholder.configure({ placeholder }),
  ]
}
