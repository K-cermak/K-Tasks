import { Extension, getMarkRange, type Editor, type Extensions } from '@tiptap/core'
import Bold from '@tiptap/extension-bold'
import Document from '@tiptap/extension-document'
import HardBreak from '@tiptap/extension-hard-break'
import Heading from '@tiptap/extension-heading'
import Italic from '@tiptap/extension-italic'
import { BulletList, ListItem, ListKeymap, OrderedList, TaskList } from '@tiptap/extension-list'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import Underline from '@tiptap/extension-underline'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import type { Mark as PmMark, Node as PmNode } from '@tiptap/pm/model'
import { isHistoryTransaction as isHistory } from '@tiptap/pm/history'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { LISTS, MAX_LIST_DEPTH } from '@/db/richtext'
import { Highlight, Link, Strike, TextColor } from './marks'
import { TaskItem } from './tasks'

const ITEMS = new Set(['listItem', 'taskItem'])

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
          if (!item && ITEMS.has(node.type.name)) item = node
        }
        if (!item) return false
        // Swallowed rather than passed on, so Tab never leaves the notes for the next field.
        return lists + 1 + nestedDepth(item) > MAX_LIST_DEPTH ||
          !editor.can().sinkListItem(item.type.name)
          ? true
          : false
      },
    }
  },
})

/** The end of the text of a list's last item, at any depth. */
function lastItemEnd(doc: PmNode, listEnd: number): number {
  // From the end of the list inwards: the last item closes with its paragraph or a nested list.
  let pos = listEnd - 1
  while (!doc.resolve(pos).parent.isTextblock) pos -= 1
  return pos
}

/**
 * Backspace at the start of a text below a list joins it to the last item, and an empty line just
 * goes. Tiptap's own list keymap puts the line back, as an item here holds only one paragraph.
 * Lists that meet once the text between them is gone become one, so the numbers go on.
 */
const ListJoin = Extension.create({
  name: 'listJoin',
  // Ahead of the list keymap.
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor }) => {
        const { $from, empty } = editor.state.selection
        if (!empty || $from.parentOffset > 0 || $from.depth !== 1) return false
        const start = $from.before()
        const before = editor.state.doc.resolve(start).nodeBefore
        if (!before || !LISTS.has(before.type.name)) return false
        // A list just made by typing "1. " is undone first.
        if (editor.commands.undoInputRule()) return true
        return editor.commands.command(({ tr }) => {
          const end = lastItemEnd(tr.doc, start)
          const text = $from.parent.content
          tr.delete(start, $from.after())
          tr.insert(end, text)
          tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView()
          return true
        })
      },
    }
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('listJoin'),
        appendTransaction(transactions, before, after) {
          const edits = transactions.filter((tr) => tr.docChanged)
          // Undo brings back what was there, and a document from another device stays as it is.
          if (!edits.length || edits.some((tr) => tr.getMeta('preventUpdate') || isHistory(tr)))
            return null
          const mapping = new Mapping(edits.flatMap((tr) => tr.mapping.maps)).invert()
          const joins: number[] = []
          after.doc.forEach((node, pos) => {
            const previous = after.doc.resolve(pos).nodeBefore
            if (!previous || !LISTS.has(node.type.name) || previous.type !== node.type) return
            const from = mapping.map(pos, -1)
            const to = mapping.map(pos, 1)
            if (from >= to) return
            const list = before.doc.resolve(from).nodeBefore
            const next = before.doc.resolve(to).nodeAfter
            if (list?.type === node.type && next?.type === node.type) joins.push(pos)
          })
          if (!joins.length) return null
          const tr = after.tr
          for (const pos of joins.reverse()) tr.join(pos)
          return tr
        },
      }),
    ]
  },
})

const isLink = (mark: PmMark) => mark.type.name === 'link'

const URL_PATTERN = /\b((?:https?:\/\/|www\.)[^\s<>"]+[^\s<>".,;:!?)\]'])/g

/** The web addresses in a text, as [start, end) offsets; trailing punctuation stays outside. */
export function findUrls(text: string): { start: number; end: number; url: string }[] {
  return [...text.matchAll(URL_PATTERN)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    url: match[0].startsWith('www.') ? `https://${match[0]}` : match[0],
  }))
}

function linkDecorations(doc: PmNode): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isText || node.marks.some(isLink)) return
    for (const { start, end, url } of findUrls(node.text ?? '')) {
      decorations.push(
        Decoration.inline(pos + start, pos + end, {
          nodeName: 'a',
          href: url,
          target: '_blank',
          rel: 'noopener noreferrer',
          class: 'rich-link',
        }),
      )
    }
  })
  return DecorationSet.create(doc, decorations)
}

/** The link the caret is in: one with its own text, or an address in the text. */
export function linkAtCaret(
  editor: Editor,
): { href: string; own?: { from: number; to: number } } | null {
  const { $from, empty } = editor.state.selection
  // Also right after a link, where typing goes on without it and the mark is not active.
  const range = getMarkRange($from, editor.schema.marks.link!)
  const mark = range && editor.state.doc.nodeAt(range.from)?.marks.find(isLink)
  if (mark) return { href: mark.attrs.href as string, own: range }
  if (!empty || !$from.parent.isTextblock) return null
  const text = $from.parent.textBetween(0, $from.parent.content.size, undefined, '\ufffc')
  const found = findUrls(text).find(
    ({ start, end }) => start <= $from.parentOffset && $from.parentOffset <= end,
  )
  return found ? { href: found.url } : null
}

/**
 * Web addresses in the text are shown as links without storing one (SPEC 4.5). All links open with a
 * click while reading, and with Ctrl or Cmd held while writing, where a click places the caret.
 */
const LinkDetect = Extension.create({
  name: 'linkDetect',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('linkDetect'),
        state: {
          init: (_, { doc }) => linkDecorations(doc),
          apply: (tr, old) => (tr.docChanged ? linkDecorations(tr.doc) : old),
        },
        props: {
          decorations(state) {
            return this.getState(state)
          },
          handleDOMEvents: {
            click(view, event) {
              const link = (event.target as HTMLElement).closest('a[href]')
              if (!link) return false
              // Inside a writable editor the browser does not follow links by itself.
              if (view.editable && !event.metaKey && !event.ctrlKey) return false
              event.preventDefault()
              window.open(link.getAttribute('href')!, '_blank', 'noopener,noreferrer')
              return true
            },
          },
        },
      }),
    ]
  },
})

/**
 * Exactly the schema the server accepts (SPEC 4.5): K-Notes' text plus the marks of
 * marks.ts and lists whose items are a paragraph and at most one nested list. Pasted content
 * outside it is reduced to these nodes by ProseMirror's schema.
 */
export function noteExtensions(
  placeholder: string,
  /** The label of an empty checklist item, and whether items can be ticked while only reading. */
  tasks: { label: string; tickable: () => boolean } = { label: '', tickable: () => true },
): Extensions {
  return [
    Document,
    Paragraph,
    Text,
    Heading.configure({ levels: [1, 2] }),
    HardBreak,
    Bold,
    Italic,
    Underline,
    Strike,
    TextColor,
    Highlight,
    Link,
    BulletList,
    OrderedList.extend({
      addAttributes() {
        const parent = this.parent?.() as { start?: object } | undefined
        return { start: parent?.start ?? { default: 1 } }
      },
    }),
    ListItem.extend({ content: 'paragraph (bulletList | orderedList | taskList)?' }),
    TaskList,
    TaskItem.configure({ label: tasks.label, tickable: tasks.tickable }),
    ListKeymap,
    ListDepth,
    ListJoin,
    LinkDetect,
    UndoRedo,
    Placeholder.configure({ placeholder }),
  ]
}
