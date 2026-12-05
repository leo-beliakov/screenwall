// How the large view comes and goes. The picture grows out of its tile as it opens and shrinks back into it as it
// closes, while the veil and buttons fade, so it's always clear the page is still there underneath. While the picture
// is in flight, its tile is hidden, so it never shows twice.

const FLIGHT_MS = 280
const FADE_MS = 200
const STEP_MS = 180
const STEP_SLIDE_PX = 32
const EASE_OUT = 'cubic-bezier(0.2, 0, 0, 1)'
const FADE_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }]
const FADE_OUT: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }]
const VEIL_AND_BUTTONS = '.large-veil, .large-chrome'

/** Fades the veil and buttons in, and grows the picture out of its tile, or fades it in if the tile is out of sight. */
export function playOpening(view: HTMLElement, picture: HTMLElement, tile: HTMLElement | null): void {
  fadeVeilAndButtons(view, 'in')
  const tilePicture = tile?.querySelector('img') ?? null
  const isTileInSight = tilePicture !== null && isInSightOnPage(tilePicture)
  const fromTile = isTileInSight ? transformOntoTile(picture, tilePicture) : null
  if (tilePicture === null || fromTile === null) {
    picture.animate(FADE_IN, { duration: FADE_MS })
    return
  }
  const growing = picture.animate([{ transform: fromTile }, { transform: 'none' }], {
    duration: FLIGHT_MS,
    easing: EASE_OUT,
  })
  hideTileDuring(growing, tilePicture)
}

/** Brings the tile into sight, then shrinks the picture back into it as the rest fades out; resolves once it's there. */
export async function playClosing(view: HTMLElement, picture: HTMLElement | null, tile: HTMLElement | null): Promise<void> {
  // A picture that was scrolled or pinched flies back whole: the stage stops cutting it off (see the styles).
  view.setAttribute('data-closing', '')
  tile?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const tilePicture = tile?.querySelector('img') ?? null
  const ontoTile = picture && tilePicture ? transformOntoTile(picture, tilePicture) : null
  const animations = fadeVeilAndButtons(view, 'out')
  if (picture && tilePicture && ontoTile) {
    // It stays over the tile once there, until the large view goes, so the hand-over can't be seen.
    const shrinking = picture.animate([{ transform: 'none' }, { transform: ontoTile }], {
      duration: FLIGHT_MS,
      easing: EASE_OUT,
      fill: 'forwards',
    })
    hideTileDuring(shrinking, tilePicture)
    animations.push(shrinking)
  } else if (picture) {
    animations.push(picture.animate(FADE_OUT, { duration: FADE_MS, fill: 'forwards' }))
  }
  await Promise.all(animations.map((animation) => animation.finished.catch(() => {})))
}

/** Slides the picture in from the side you're stepping towards: 1 for the next picture, -1 for the previous one. */
export function playStep(picture: HTMLElement, direction: number): void {
  const slideFrom = `translateX(${direction * STEP_SLIDE_PX}px)`
  const keyframes = [
    { opacity: 0, transform: slideFrom },
    { opacity: 1, transform: 'none' },
  ]
  picture.animate(keyframes, { duration: STEP_MS, easing: EASE_OUT })
}

function fadeVeilAndButtons(view: HTMLElement, direction: 'in' | 'out'): Animation[] {
  const isFadingOut = direction === 'out'
  const keyframes = isFadingOut ? FADE_OUT : FADE_IN
  const fill = isFadingOut ? 'forwards' : 'none'
  const parts = Array.from(view.querySelectorAll(VEIL_AND_BUTTONS))
  return parts.map((part) => part.animate(keyframes, { duration: FADE_MS, easing: 'ease-out', fill }))
}

function hideTileDuring(flight: Animation, tilePicture: HTMLElement): void {
  tilePicture.style.visibility = 'hidden'
  const showTile = () => tilePicture.style.removeProperty('visibility')
  flight.finished.then(showTile, showTile)
}

// The transform that lays the large picture exactly over its tile; null while the large picture has no size yet.
function transformOntoTile(picture: Element, tilePicture: Element): string | null {
  const large = picture.getBoundingClientRect()
  const tile = tilePicture.getBoundingClientRect()
  const hasSize = large.width > 0 && large.height > 0
  if (!hasSize) return null
  const shift = `translate(${tile.left - large.left}px, ${tile.top - large.top}px)`
  const shrink = `scale(${tile.width / large.width}, ${tile.height / large.height})`
  return `${shift} ${shrink}`
}

// A tile scrolled out of its row, or off the canvas, can still be inside the window, so this checks both.
function isInSightOnPage(tilePicture: Element): boolean {
  const row = tilePicture.closest('.row')
  const canvas = tilePicture.closest('.canvas')
  if (!row || !canvas) return false
  const tile = tilePicture.getBoundingClientRect()
  return overlaps(tile, row.getBoundingClientRect()) && overlaps(tile, canvas.getBoundingClientRect())
}

function overlaps(a: DOMRect, b: DOMRect): boolean {
  return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom
}
