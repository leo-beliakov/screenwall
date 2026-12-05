// How big a picture is in the large view. It opens as big as fits its room, unless that would make it much smaller
// than the project's other pictures of its width, as with a screen that scrolls: then it opens at the size they open
// at and scrolls down. Pinching zooms it, between all of it in sight and its own size.

/** A width and a height: of a picture in its own pixels, or of the room the large view has for it. */
export type Size = { width: number; height: number }

/** The smallest and the largest scale pinching can take a picture to. */
export type ZoomLimits = { smallest: number; largest: number }

const OWN_SIZE = 1
// A picture that would show at less than this share of the usual size, if all of it had to fit, counts as long.
const SMALLEST_SHARE_OF_USUAL_SIZE = 0.75

/** The scale at which all of a picture fits its room, as big as it can be. */
export function scaleToFitWhole(picture: Size, room: Size): number {
  return Math.min(room.width / picture.width, room.height / picture.height)
}

/** The scale a picture opens at: all of it in sight, or the usual size for its width if it's much longer than usual. */
export function openingScale(picture: Size, room: Size, projectPictures: Size[]): number {
  const usualHeight = usualHeightAtWidth(picture.width, projectPictures) ?? picture.height
  const wholeScale = scaleToFitWhole(picture, room)
  const usualScale = scaleToFitWhole({ width: picture.width, height: usualHeight }, room)
  const isLong = wholeScale < usualScale * SMALLEST_SHARE_OF_USUAL_SIZE
  return isLong ? usualScale : wholeScale
}

/** How far pinching goes: out until all of the picture is in sight, in until it's shown at its own size. */
export function zoomLimits(picture: Size, room: Size, opening: number): ZoomLimits {
  const wholeScale = scaleToFitWhole(picture, room)
  return { smallest: Math.min(wholeScale, OWN_SIZE), largest: Math.max(opening, OWN_SIZE) }
}

export function keepWithinLimits(scale: number, limits: ZoomLimits): number {
  return Math.min(limits.largest, Math.max(limits.smallest, scale))
}

// The middle height among the project's pictures of this width; of two middle ones, the shorter, so that with one
// screen and one long version of it, the screen is the usual one.
function usualHeightAtWidth(width: number, pictures: Size[]): number | null {
  const heights = pictures.filter((picture) => picture.width === width).map((picture) => picture.height)
  if (heights.length === 0) return null
  const shortestFirst = heights.sort((a, b) => a - b)
  const middle = Math.floor((shortestFirst.length - 1) / 2)
  return shortestFirst[middle]
}
