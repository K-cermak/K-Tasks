/** Case and diacritics folding, so "cerny" finds "Černý" (SPEC 12, Search). */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
}

/** Every word of the query must appear somewhere in the folded text. */
export function matches(searchText: string | undefined, query: string): boolean {
  const terms = fold(query).split(/\s+/).filter(Boolean)
  return terms.length > 0 && terms.every((term) => (searchText ?? '').includes(term))
}
