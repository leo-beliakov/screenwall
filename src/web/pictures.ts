import type { Group, Page, Picture } from './api.ts'

// The order you step through a page's pictures in.

/** A picture on a page, with the group it's in (null for a loose picture). */
export type PlacedPicture = { picture: Picture; group: Group | null }

/** Every picture on a page in reading order: along each row, then on to the next group, then the loose pictures. */
export function picturesInReadingOrder(page: Page): PlacedPicture[] {
  const groupedPictures = page.groups.flatMap((group) => group.pictures.map((picture) => ({ picture, group })))
  const loosePictures = page.loosePictures.map((picture) => ({ picture, group: null }))
  return [...groupedPictures, ...loosePictures]
}
