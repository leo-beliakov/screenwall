// How file and folder names turn into labels, order and address parts. The rules are in docs/guide.md.

const ORDER_PREFIX = /^(\d+)_(.+)$/
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

/** A name split into its order number (null without one) and the rest, which is what people see. */
export type ParsedName = { order: number | null; rest: string }

export function parseName(name: string): ParsedName {
  const match = ORDER_PREFIX.exec(name)
  if (!match) return { order: null, rest: name }
  return { order: Number(match[1]), rest: match[2] }
}

/** "2_no_schedules" shows as "No schedules": no order number, underscores as spaces, first letter capital. */
export function labelFromName(name: string): string {
  const spaced = parseName(name).rest.replaceAll('_', ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** The address part of a name: the name without its order number, so reordering doesn't break addresses. */
export function slugFromName(name: string): string {
  return parseName(name).rest
}

/** Numbered names first, lowest number first (2 before 10); names without a number follow, A to Z. */
export function compareNames(a: string, b: string): number {
  const parsedA = parseName(a)
  const parsedB = parseName(b)
  if (parsedA.order !== null && parsedB.order !== null && parsedA.order !== parsedB.order) {
    return parsedA.order - parsedB.order
  }
  if (parsedA.order === null && parsedB.order !== null) return 1
  if (parsedA.order !== null && parsedB.order === null) return -1
  return collator.compare(labelFromName(a), labelFromName(b)) || (a < b ? -1 : a > b ? 1 : 0)
}

/** Gives the second of two equal address parts "-2", the third "-3", and so on, keeping the order. */
export function makeSlugsUnique(slugs: string[], reserved: Iterable<string> = []): string[] {
  const taken = new Set(reserved)
  return slugs.map((slug) => {
    let candidate = slug
    for (let copy = 2; taken.has(candidate); copy++) candidate = `${slug}-${copy}`
    taken.add(candidate)
    return candidate
  })
}
