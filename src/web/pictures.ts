import type { ImageSize } from '../server/imageSize.ts'
import type { Group, Page, Picture } from './api.ts'

// What the page reads from a page's pictures: each one's size, and the order you step through them in.

/** A picture on a page, with the group it's in (null for a loose picture). */
export type PlacedPicture = { picture: Picture; group: Group | null }

/** A picture's size in its own pixels, or null when Screenwall couldn't read it. */
export function sizeOfPicture(picture: Picture): ImageSize | null {
  const { width, height } = picture
  return width !== null && height !== null ? { width, height } : null
}

/** Every picture on a page in reading order: along each row, then on to the next group, then the loose pictures. */
export function picturesInReadingOrder(page: Page): PlacedPicture[] {
  const groupedPictures = page.groups.flatMap((group) => group.pictures.map((picture) => ({ picture, group })))
  const loosePictures = page.loosePictures.map((picture) => ({ picture, group: null }))
  return [...groupedPictures, ...loosePictures]
}
