import { fold } from '@/db/search'
import type { IconCategory, IconEntry } from '@/icons'

// Chinese, Japanese and Thai are written without spaces, so a word may start anywhere in a name.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u

const words = (text: string) => fold(text).split(/[^\p{L}\p{N}]+/u)

/**
 * The icons whose English name, English keywords or category name have a word starting with each
 * word of the query (SPEC 12). Matches by name come first, those by category last.
 */
export function searchIcons(
  icons: Iterable<IconEntry>,
  query: string,
  categoryNames: Record<IconCategory, string>,
): IconEntry[] {
  const terms = words(query).filter(Boolean)
  if (!terms.length) return []
  const inCategory = terms.map(
    (term) =>
      new Set(
        Object.entries(categoryNames)
          .filter(([, name]) =>
            UNSPACED.test(term)
              ? fold(name).includes(term)
              : words(name).some((word) => word.startsWith(term)),
          )
          .map(([category]) => category as IconCategory),
      ),
  )
  const found: IconEntry[][] = [[], [], []]
  for (const icon of icons) {
    const name = words(icon.key)
    const tags = words(icon.tags)
    const ranks = terms.map((term, index) => {
      if (name.some((word) => word.startsWith(term))) return 0
      if (tags.some((word) => word.startsWith(term))) return 1
      return icon.categories.some((category) => inCategory[index]!.has(category)) ? 2 : 3
    })
    found[Math.max(...ranks)]?.push(icon)
  }
  return found.flat()
}
