import type { Page } from './api.ts'

// Sub-pages: a page's folders that hold only folders, like References split into one page per app. The project's
// pages come as one list, each page followed by its sub-pages.

/** What an address opens: a page or sub-page, and the picture open large on it, if any. */
export type PlaceOfAddress = { page: Page | null; groupSlug: string | null; pictureSlug: string | null }

export const NO_PLACE: PlaceOfAddress = { page: null, groupSlug: null, pictureSlug: null }

export function topLevelPagesOf(pages: Page[]): Page[] {
  return pages.filter((page) => page.parentSlug === null)
}

export function subPagesOf(pages: Page[], page: Page): Page[] {
  return pages.filter((candidate) => candidate.parentSlug === page.slug)
}

export function parentOf(pages: Page[], page: Page): Page | null {
  return pages.find((candidate) => candidate.slug === page.parentSlug) ?? null
}

/** A page's name, after its page's for a sub-page: "References › Opal". */
export function fullLabelOf(pages: Page[], page: Page): string {
  const parent = parentOf(pages, page)
  return parent ? `${parent.label} › ${page.label}` : page.label
}

// After /<project>/<page> may come a sub-page's own part, then /<group>/<picture>, or /<picture> for a loose one.
// Without a page part, the address opens the first page. Parts match in any case when nothing matches exactly.
export function findPlaceOfAddress(pages: Page[], pagePart: string | null, partsAfterPage: string[]): PlaceOfAddress {
  const topLevelPages = topLevelPagesOf(pages)
  const topLevelPage = pagePart === null ? (topLevelPages[0] ?? null) : findByPart(topLevelPages, pagePart)
  if (topLevelPage === null) return NO_PLACE
  const subPage = findSubPageOfAddress(pages, topLevelPage, partsAfterPage)
  const partsAfterSubPage = subPage === null ? partsAfterPage : partsAfterPage.slice(1)
  return { page: subPage ?? topLevelPage, ...pictureOfParts(partsAfterSubPage) }
}

// A sub-page's address part never equals one of its page's groups or loose pictures, but may differ from one only in
// case. Then the group or picture, named exactly, wins.
function findSubPageOfAddress(pages: Page[], page: Page, partsAfterPage: string[]): Page | null {
  const [firstPart] = partsAfterPage
  if (firstPart === undefined) return null
  const isOwnGroupOrPicture = [...page.groups, ...page.loosePictures].some((item) => item.slug === firstPart)
  if (isOwnGroupOrPicture) return null
  const ownPartOf = (subPage: Page) => subPage.slug.slice(page.slug.length + 1)
  return findByPart(subPagesOf(pages, page), firstPart, ownPartOf)
}

function pictureOfParts(parts: string[]): Omit<PlaceOfAddress, 'page'> {
  const pictureSlug = parts.length === 0 ? null : parts[parts.length - 1]
  const groupSlug = parts.length >= 2 ? parts[0] : null
  return { groupSlug, pictureSlug }
}

function findByPart(pages: Page[], part: string, partOf = (page: Page) => page.slug): Page | null {
  const exactMatch = pages.find((page) => partOf(page) === part)
  const anyCaseMatch = pages.find((page) => partOf(page).toLowerCase() === part.toLowerCase())
  return exactMatch ?? anyCaseMatch ?? null
}
