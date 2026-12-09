import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { noteExtensions } from './extensions'

let editor: Editor | null = null
afterEach(() => editor?.destroy())

/**
 * An editor with a paragraph per string ("\n" a hard break inside one), with the cursor at a
 * position or at the end of the text. Not HTML, which would drop the spaces that matter here.
 */
function editorWith(paragraphs: string[], at?: number): Editor {
  const content = paragraphs.map((text) => ({
    type: 'paragraph',
    content: text
      .split('\n')
      .flatMap((part, i) => [
        ...(i > 0 ? [{ type: 'hardBreak' }] : []),
        ...(part ? [{ type: 'text', text: part }] : []),
      ]),
  }))
  editor = new Editor({ extensions: noteExtensions(''), content: { type: 'doc', content } })
  editor.commands.setTextSelection(at ?? editor.state.doc.content.size - 1)
  return editor
}

/** Enter as the keyboard sends it, through the editor's key handlers. */
function enter(e: Editor): void {
  const event = new KeyboardEvent('keydown', { key: 'Enter' })
  const handled = e.view.someProp('handleKeyDown', (handle) => handle(e.view, event))
  if (!handled) e.commands.splitBlock()
}

function lines(e: Editor): string[] {
  return e.state.doc.children.map((p) => p.textBetween(0, p.content.size, undefined, '\n'))
}

describe('dash lists', () => {
  it('starts the next line with a dash', () => {
    const e = editorWith(['- milk'])
    enter(e)
    expect(lines(e)).toEqual(['- milk', '- '])
    e.commands.insertContent('eggs')
    expect(lines(e)).toEqual(['- milk', '- eggs'])
  })

  it('keeps the indentation', () => {
    const e = editorWith(['  - milk'])
    enter(e)
    expect(lines(e)).toEqual(['  - milk', '  - '])
  })

  it('ends the list on an empty item', () => {
    const e = editorWith(['- milk', '- '])
    enter(e)
    expect(lines(e)).toEqual(['- milk', ''])
  })

  it('moves the rest of the line into the new item', () => {
    const e = editorWith(['- milkeggs'], 7)
    enter(e)
    expect(lines(e)).toEqual(['- milk', '- eggs'])
  })

  it('leaves lines without a dash and space alone', () => {
    for (const text of ['milk', '-5 degrees', 'a - b']) {
      const e = editorWith([text])
      enter(e)
      expect(lines(e)).toEqual([text, ''])
      e.destroy()
    }
  })

  it('reads the line after a hard break', () => {
    const e = editorWith(['Shopping\n- milk'])
    enter(e)
    expect(lines(e)).toEqual(['Shopping\n- milk', '- '])
  })
})
