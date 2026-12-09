/** The rich text document of SPEC 4.5, as far as this device reads it. */
export interface RichNode {
  type: string
  text?: string
  attrs?: { start?: number; level?: number }
  content?: RichNode[]
}

export function emptyDoc(): RichNode {
  return { type: 'doc', content: [] }
}

function inline(node: RichNode): string {
  return (node.content ?? []).map((n) => (n.type === 'text' ? (n.text ?? '') : '\n')).join('')
}

function listLines(list: RichNode, indent: string): string[] {
  return (list.content ?? []).flatMap((item, n) => {
    const marker = list.type === 'bulletList' ? '- ' : `${(list.attrs?.start ?? 1) + n}. `
    return (item.content ?? []).flatMap((part) =>
      part.type === 'paragraph' ? [indent + marker + inline(part)] : listLines(part, indent + '  '),
    )
  })
}

/** Blocks become lines, list items lines with a marker, as on the server. */
export function plainText(doc: RichNode): string {
  return (doc.content ?? [])
    .flatMap((block) =>
      block.type === 'bulletList' || block.type === 'orderedList'
        ? listLines(block, '')
        : [inline(block)],
    )
    .join('\n')
}
