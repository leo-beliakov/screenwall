/** A greyscale picture: one byte per pixel, row by row, from 0 (black) to 255 (white). */
export type GreyImage = { width: number; height: number; pixels: Uint8Array };

/** A rectangle in pixels, from its top-left corner. */
export type Rect = { x: number; y: number; width: number; height: number };

/** A point in pixels. */
export type Point = { x: number; y: number };

// Every grey is a multiple of 17, so it maps exactly onto the GIF's palette of 16 greys.
export const BLACK = 0;
export const DARK_GREY = 85;
export const MID_GREY = 170;
export const LIGHT_GREY = 221;
export const PALE_GREY = 238;
export const WHITE = 255;

/** Creates an all-white picture. */
export function createWhiteImage(width: number, height: number): GreyImage {
  const pixels = new Uint8Array(width * height).fill(WHITE);
  return { width, height, pixels };
}

/** Fills a rectangle, clipped to the picture. */
export function fillRect(image: GreyImage, rect: Rect, grey: number): void {
  fillRoundedRect(image, rect, 0, grey);
}

/** Fills a rectangle whose corners are rounded by `radius`, clipped to the picture. */
export function fillRoundedRect(image: GreyImage, rect: Rect, radius: number, grey: number): void {
  const pixelRect = roundToWholePixels(rect);
  for (let y = pixelRect.y; y < pixelRect.y + pixelRect.height; y++) {
    const span = findRoundedRectSpan(pixelRect, radius, y);
    fillRowSpan(image, y, span.start, span.end, grey);
  }
}

/** Draws the outline of a rounded rectangle, `thickness` pixels wide, inside its edge. */
export function strokeRoundedRect(image: GreyImage, rect: Rect, radius: number, thickness: number, grey: number): void {
  const outerRect = roundToWholePixels(rect);
  const innerRect = insetRect(outerRect, thickness);
  const innerRadius = Math.max(0, radius - thickness);
  for (let y = outerRect.y; y < outerRect.y + outerRect.height; y++) {
    const outer = findRoundedRectSpan(outerRect, radius, y);
    const isBesideInnerRect = y >= innerRect.y && y < innerRect.y + innerRect.height;
    if (!isBesideInnerRect) {
      fillRowSpan(image, y, outer.start, outer.end, grey);
      continue;
    }
    const inner = findRoundedRectSpan(innerRect, innerRadius, y);
    fillRowSpan(image, y, outer.start, inner.start, grey);
    fillRowSpan(image, y, inner.end, outer.end, grey);
  }
}

/** Fills a circle around `center`. */
export function fillCircle(image: GreyImage, center: Point, radius: number, grey: number): void {
  fillRoundedRect(image, squareAround(center, radius), radius, grey);
}

/** Draws a circle's outline, `thickness` pixels wide, inside its edge. */
export function strokeCircle(image: GreyImage, center: Point, radius: number, thickness: number, grey: number): void {
  strokeRoundedRect(image, squareAround(center, radius), radius, thickness, grey);
}

/** Draws a straight line with a square pen `thickness` pixels wide. */
export function drawLine(image: GreyImage, from: Point, to: Point, thickness: number, grey: number): void {
  const stepCount = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
  for (let step = 0; step <= stepCount; step++) {
    const progress = step / stepCount;
    const penCenter = { x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress };
    fillRect(image, squareAround(penCenter, thickness / 2), grey);
  }
}

function findRoundedRectSpan(rect: Rect, radius: number, y: number): { start: number; end: number } {
  const cornerRadius = Math.min(radius, rect.width / 2, rect.height / 2);
  const rowsFromTop = y - rect.y;
  const rowsFromBottom = rect.y + rect.height - 1 - y;
  const rowsFromNearestEdge = Math.min(rowsFromTop, rowsFromBottom);
  const isCornerRow = rowsFromNearestEdge < cornerRadius;
  const inset = isCornerRow ? measureCornerInset(cornerRadius, rowsFromNearestEdge) : 0;
  return { start: rect.x + inset, end: rect.x + rect.width - inset };
}

function measureCornerInset(radius: number, rowsFromEdge: number): number {
  const distanceFromCornerCenter = radius - rowsFromEdge - 0.5;
  const halfChord = Math.sqrt(radius * radius - distanceFromCornerCenter * distanceFromCornerCenter);
  return Math.round(radius - halfChord);
}

function fillRowSpan(image: GreyImage, y: number, start: number, end: number, grey: number): void {
  const isRowInside = y >= 0 && y < image.height;
  const clippedStart = Math.max(0, start);
  const clippedEnd = Math.min(image.width, end);
  if (!isRowInside || clippedStart >= clippedEnd) return;
  const rowOffset = y * image.width;
  image.pixels.fill(grey, rowOffset + clippedStart, rowOffset + clippedEnd);
}

function roundToWholePixels(rect: Rect): Rect {
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  const width = Math.round(rect.x + rect.width) - x;
  const height = Math.round(rect.y + rect.height) - y;
  return { x, y, width, height };
}

function insetRect(rect: Rect, inset: number): Rect {
  return { x: rect.x + inset, y: rect.y + inset, width: rect.width - 2 * inset, height: rect.height - 2 * inset };
}

function squareAround(center: Point, halfSize: number): Rect {
  return { x: center.x - halfSize, y: center.y - halfSize, width: 2 * halfSize, height: 2 * halfSize };
}
