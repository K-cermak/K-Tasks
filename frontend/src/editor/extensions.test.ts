import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { limitLists, plainText, type RichNode } from '@/db/richtext'
import { findUrls, linkAtCaret, noteExtensions } from './extensions'

let editor: Editor | null = null
afterEach(() => editor?.destroy())

function make(content: RichNode = { type: 'doc', content: [{ type: 'paragraph' }] }): Editor {
  editor = new Editor({ extensions: noteExtensions(''), content: content as never })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return editor
}

/** Text as the keyboard types it, through the input rules. */
function type(e: Editor, text: string): void {
  for (const char of text) {
    const { from, to } = e.state.selection
    const handled = e.view.someProp('handleTextInput', (f) =>
      f(e.view, from, to, char, () => e.state.tr),
    )
    if (!handled) e.commands.insertContent(char)
  }
}

function key(e: Editor, name: string): boolean {
  const event = new KeyboardEvent('keydown', { key: name })
  return !!e.view.someProp('handleKeyDown', (handle) => handle(e.view, event))
}

const item = (text: string, nested?: RichNode): RichNode => ({
  type: 'listItem',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...(nested ? [nested] : [])],
})
const bullets = (...items: RichNode[]): RichNode => ({ type: 'bulletList', content: items })

describe('notes editor', () => {
  it('turns "- " and "1. " into lists, ordered ones with only a start', () => {
    const e = make()
    type(e, '- ')
    expect(e.getJSON().content?.[0]?.type).toBe('bulletList')
    const f = make()
    type(f, '1. ')
    expect(f.getJSON().content?.[0]).toMatchObject({ type: 'orderedList', attrs: { start: 1 } })
    expect(Object.keys(f.getJSON().content?.[0]?.attrs ?? {})).toEqual(['start'])
  })

  it('nests list items with Tab, at most three levels deep', () => {
    const e = make({
      type: 'doc',
      content: [bullets(item('a', bullets(item('b', bullets(item('c'), item('d'))))))],
    })
    expect(key(e, 'Tab')).toBe(true)
    const depth = (node: RichNode): number =>
      Math.max(0, ...(node.content ?? []).map((c) => (c.type === 'bulletList' ? 1 : 0) + depth(c)))
    expect(depth(e.getJSON() as RichNode)).toBe(3)
  })

  it('keeps list items to a paragraph and one nested list', () => {
    const e = make()
    e.commands.setContent('<ul><li><h1>Title</h1><p>one</p><p>two</p></li></ul>')
    for (const node of (e.getJSON().content?.[0]?.content ?? []) as RichNode[]) {
      expect(node.content?.[0]?.type).toBe('paragraph')
      expect(node.content?.slice(1).every((c) => c.type !== 'paragraph')).toBe(true)
    }
  })
})

describe('text around lists', () => {
  const text = (value: string): RichNode => ({
    type: 'paragraph',
    ...(value && { content: [{ type: 'text', text: value }] }),
  })
  const numbers = (...items: RichNode[]): RichNode => ({
    type: 'orderedList',
    attrs: { start: 1 },
    content: items,
  })
  const doc = (...content: RichNode[]): RichNode => ({ type: 'doc', content })
  /** Puts the caret at the start of the nth block of the document. */
  const caretIn = (e: Editor, index: number) => {
    let pos = 0
    for (let i = 0; i < index; i++) pos += e.state.doc.child(i).nodeSize
    e.commands.setTextSelection(pos + 1)
  }

  it('removes an empty line between two lists, which become one', () => {
    const e = make(doc(numbers(item('a')), text(''), numbers(item('b'))))
    caretIn(e, 1)
    expect(key(e, 'Backspace')).toBe(true)
    expect(e.getJSON()).toEqual(doc(numbers(item('a'), item('b'))))
    e.commands.undo()
    expect(e.state.doc.childCount).toBe(3)
    e.commands.redo()
    type(e, 'x')
    expect(e.getJSON()).toEqual(doc(numbers(item('ax'), item('b'))))
  })

  it('joins a text to the last item above it, at any depth', () => {
    const e = make(doc(bullets(item('a', bullets(item('b')))), text('c'), text('d')))
    caretIn(e, 1)
    expect(key(e, 'Backspace')).toBe(true)
    expect(e.getJSON()).toEqual(doc(bullets(item('a', bullets(item('bc')))), text('d')))
  })

  it('leaves lists of different kinds, and lists that were side by side, apart', () => {
    const e = make(doc(numbers(item('a')), text(''), bullets(item('b'))))
    caretIn(e, 1)
    key(e, 'Backspace')
    expect(e.getJSON()).toEqual(doc(numbers(item('a')), bullets(item('b'))))
    const f = make(doc(numbers(item('a')), numbers(item('b'))))
    f.commands.setTextSelection(f.state.doc.content.size - 2)
    type(f, 'x')
    expect(f.state.doc.childCount).toBe(2)
    f.commands.setContent(doc(numbers(item('c')), numbers(item('d'))), {
      emitUpdate: false,
    })
    expect(f.state.doc.childCount).toBe(2)
  })
})

describe('links', () => {
  it('finds web addresses and leaves trailing punctuation out', () => {
    expect(findUrls('See https://example.com/a?b=1, or http://x.test.')).toEqual([
      { start: 4, end: 29, url: 'https://example.com/a?b=1' },
      { start: 34, end: 47, url: 'http://x.test' },
    ])
    expect(findUrls('no link, example.com')).toEqual([])
    expect(findUrls('www.example.com, www.')).toEqual([
      { start: 0, end: 15, url: 'https://www.example.com' },
    ])
  })

  it('shows them as links without storing a mark', () => {
    const e = make({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Go to https://example.com now' }] },
      ],
    })
    const link = e.view.dom.querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://example.com')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(JSON.stringify(e.getJSON())).not.toContain('marks')
  })
})

describe('marks', () => {
  const marked = (type: string, attrs: Record<string, unknown>): RichNode => ({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'word', marks: [{ type, attrs }] }] },
    ],
  })

  it('keeps a link with its own text, and says where the caret is', () => {
    const doc = marked('link', { href: 'https://example.com' })
    const e = make(doc)
    expect(e.getJSON()).toEqual(doc)
    expect(linkAtCaret(e)).toEqual({
      href: 'https://example.com',
      own: { from: 1, to: 5 },
    })
    e.commands.setContent('<p>see www.example.com</p>')
    e.commands.setTextSelection(8)
    expect(linkAtCaret(e)).toEqual({ href: 'https://www.example.com' })
    e.commands.setTextSelection(2)
    expect(linkAtCaret(e)).toBeNull()
  })

  it('takes only what the server accepts from pasted text', () => {
    const e = make()
    e.commands.setContent(
      '<p><a href="javascript:alert(1)">a</a><a href="/b">b</a>' +
        '<span data-span="url(x)">c</span><span style="color: red">d</span></p>',
    )
    expect(JSON.stringify(e.getJSON())).not.toContain('marks')
    e.commands.setContent(
      '<p><a href="https://example.com/x">a</a><mark data-mark="lime">b</mark></p>',
    )
    expect(e.getJSON().content?.[0]?.content?.map((n) => n.marks)).toEqual([
      [{ type: 'link', attrs: { href: 'https://example.com/x' } }],
      [{ type: 'highlight', attrs: { color: 'lime' } }],
    ])
  })
})

describe('checklists', () => {
  const task = (text: string, checked: boolean, nested?: RichNode): RichNode => ({
    ...item(text, nested),
    type: 'taskItem',
    attrs: { checked },
  })
  const tasks = (...items: RichNode[]): RichNode => ({ type: 'taskList', content: items })

  it('start from "[ ] " and nest with Tab', () => {
    const e = make()
    type(e, '[ ] a')
    key(e, 'Enter')
    type(e, 'b')
    expect(key(e, 'Tab')).toBe(true)
    expect(e.getJSON().content?.[0]).toEqual(tasks(task('a', false, tasks(task('b', false)))))
  })

  it('tick while the text is read-only, unless they may not', () => {
    for (const allowed of [true, false]) {
      editor = new Editor({
        extensions: noteExtensions('', { label: 'Done', tickable: () => allowed }),
        content: { type: 'doc', content: [tasks(task('a', false))] },
        editable: false,
      })
      const box = editor.view.dom.querySelector('input')!
      expect(box.getAttribute('aria-label')).toBe('a')
      // Not a click, which the editor would look up by its place on the screen.
      box.checked = true
      box.dispatchEvent(new Event('change'))
      expect(box.checked).toBe(allowed)
      expect(editor.getJSON().content?.[0]).toEqual(tasks(task('a', allowed)))
    }
  })

  it('read as text with their boxes, and change kind when moved up into another list', () => {
    const deep = tasks(task('c', true))
    const doc = { type: 'doc', content: [bullets(item('a', tasks(task('b', false, deep))))] }
    expect(plainText(doc)).toBe('- a\n  - [ ] b\n    - [x] c')
    expect(limitLists(doc, 1).content).toEqual([bullets(item('a'), item('b'), item('c'))])
  })
})

describe('limitLists', () => {
  it('moves items nested too deep up to the deepest level allowed', () => {
    const doc = {
      type: 'doc',
      content: [bullets(item('a', bullets(item('b', bullets(item('c'))))))],
    }
    expect(limitLists(doc, 2)).toEqual({
      type: 'doc',
      content: [bullets(item('a', bullets(item('b'), item('c'))))],
    })
    expect(limitLists(doc)).toEqual(doc)
  })
})
