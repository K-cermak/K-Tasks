/** The rich text document of SPEC 4.5, as far as this device reads it. */
export interface RichNode {
  type: string
  text?: string
  attrs?: { start?: number; level?: number }
  content?: RichNode[]
}

/** How deep lists may nest (SPEC 4.5), as the server checks. */
export const MAX_LIST_DEPTH = 3

const isList = (node: RichNode) => node.type === 'bulletList' || node.type === 'orderedList'

/**
 * Lists nested deeper than the server accepts, as from a paste, with the items below the limit
 * moved up to the deepest level allowed.
 */
export function limitLists(doc: RichNode, max = MAX_LIST_DEPTH): RichNode {
  const fix = (list: RichNode, depth: number): RichNode => ({
    ...list,
    content: (list.content ?? []).flatMap((item) => {
      const [paragraph, nested] = item.content ?? []
      if (!paragraph || !nested) return [item]
      if (depth < max) return [{ ...item, content: [paragraph, fix(nested, depth + 1)] }]
      return [{ ...item, content: [paragraph] }, ...(fix(nested, depth).content ?? [])]
    }),
  })
  return { ...doc, content: (doc.content ?? []).map((b) => (isList(b) ? fix(b, 1) : b)) }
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
