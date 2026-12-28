/**
 * A name for another puzzle made from one called `title`: "Lake", "Lake 2", "Lake 3".
 * A number already at the end is only counted up when the plain name is in use, so
 * "Route 66" doesn't turn into "Route 67".
 */
export function numberedTitle(title: string, taken: readonly string[]): string {
  const used = new Set(taken)
  if (!used.has(title)) return title
  const base = /^(.+) \d+$/.exec(title)?.[1]
  const stem = base && used.has(base) ? base : title
  let n = 2
  while (used.has(`${stem} ${n}`)) n++
  return `${stem} ${n}`
}

/** A puzzle's first name, from the file it is made of. */
export const titleOf = (fileName: string) => fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Untitled'
