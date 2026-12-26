import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { limitLists, type RichNode } from '@/db/richtext'
import { findUrls, noteExtensions } from './extensions'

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

describe('links', () => {
  it('finds web addresses and leaves trailing punctuation out', () => {
    expect(findUrls('See https://example.com/a?b=1, or http://x.test.')).toEqual([
      { start: 4, end: 29, url: 'https://example.com/a?b=1' },
      { start: 34, end: 47, url: 'http://x.test' },
    ])
    expect(findUrls('no link, example.com')).toEqual([])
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
