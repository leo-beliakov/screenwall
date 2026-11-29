import type { GreyImage } from "./draw.ts";
import { fillRect } from "./draw.ts";

/** How text is drawn: `scale` screen pixels per font pixel, in one grey. */
export type TextStyle = { scale: number; grey: number };

type Glyph = boolean[][];

const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;
const LETTER_SPACING = 1;

// A hand-written 5×7 font. Each block is a line naming its characters, then their seven rows; "#" is ink.
const FONT_SHEET = `
A     B     C     D     E     F     G
.###. ####. .###. ####. ##### ##### .###.
#...# #...# #...# #...# #.... #.... #...#
#...# #...# #.... #...# #.... #.... #....
##### ####. #.... #...# ####. ####. #.###
#...# #...# #.... #...# #.... #.... #...#
#...# #...# #...# #...# #.... #.... #...#
#...# ####. .###. ####. ##### #.... .###.

H     I     J     K     L     M     N
#...# .###. ..### #...# #.... #...# #...#
#...# ..#.. ...#. #..#. #.... ##.## #...#
#...# ..#.. ...#. #.#.. #.... #.#.# ##..#
##### ..#.. ...#. ##... #.... #.#.# #.#.#
#...# ..#.. ...#. #.#.. #.... #...# #..##
#...# ..#.. #..#. #..#. #.... #...# #...#
#...# .###. .##.. #...# ##### #...# #...#

O     P     Q     R     S     T     U
.###. ####. .###. ####. .#### ##### #...#
#...# #...# #...# #...# #.... ..#.. #...#
#...# #...# #...# #...# #.... ..#.. #...#
#...# ####. #...# ####. .###. ..#.. #...#
#...# #.... #.#.# #.#.. ....# ..#.. #...#
#...# #.... #..#. #..#. ....# ..#.. #...#
.###. #.... .##.# #...# ####. ..#.. .###.

V     W     X     Y     Z     0     1
#...# #...# #...# #...# ##### .###. ..#..
#...# #...# #...# #...# ....# #...# .##..
#...# #...# .#.#. .#.#. ...#. #..## ..#..
#...# #.#.# ..#.. ..#.. ..#.. #.#.# ..#..
#...# #.#.# .#.#. ..#.. .#... ##..# ..#..
.#.#. #.#.# #...# ..#.. #.... #...# ..#..
..#.. .#.#. #...# ..#.. ##### .###. .###.

2     3     4     5     6     7     8
.###. ##### ...#. ##### ..##. ##### .###.
#...# ...#. ..##. #.... .#... ....# #...#
....# ..#.. .#.#. ####. #.... ...#. #...#
...#. ...#. #..#. ....# ####. ..#.. .###.
..#.. ....# ##### ....# #...# .#... #...#
.#... #...# ...#. #...# #...# .#... #...#
##### .###. ...#. .###. .###. .#... .###.

9     -     .     ,     :     '     ?
.###. ..... ..... ..... ..... ..#.. .###.
#...# ..... ..... ..... .##.. ..#.. #...#
#...# ..... ..... ..... .##.. ..#.. ....#
.#### .###. ..... ..... ..... ..... ...#.
....# ..... ..... .##.. .##.. ..... ..#..
...#. ..... .##.. ..#.. .##.. ..... .....
.##.. ..... .##.. .#... ..... ..... ..#..

!     /
..#.. .....
..#.. ....#
..#.. ...#.
..#.. ..#..
..#.. .#...
..... #....
..#.. .....
`;

const GLYPHS = parseFontSheet(FONT_SHEET);

/** Draws one line of text with its top-left corner at (`left`, `top`); lower case shows as upper case. */
export function drawText(image: GreyImage, text: string, left: number, top: number, style: TextStyle): void {
  const characters = [...text.toUpperCase()];
  const advance = (GLYPH_WIDTH + LETTER_SPACING) * style.scale;
  const glyphTop = Math.round(top);
  characters.forEach((character, index) => {
    const glyph = findGlyph(character);
    const glyphLeft = Math.round(left) + index * advance;
    drawGlyph(image, glyph, glyphLeft, glyphTop, style);
  });
}

/** Draws one line of text centred on `centerX`. */
export function drawCentredText(image: GreyImage, text: string, centerX: number, top: number, style: TextStyle): void {
  const left = centerX - measureTextWidth(text, style.scale) / 2;
  drawText(image, text, left, top, style);
}

/** Width in pixels of one line of text at `scale`. */
export function measureTextWidth(text: string, scale: number): number {
  const characterCount = [...text].length;
  const fontPixels = Math.max(0, characterCount * (GLYPH_WIDTH + LETTER_SPACING) - LETTER_SPACING);
  return fontPixels * scale;
}

/** Height in pixels of a line of text at `scale`. */
export function measureTextHeight(scale: number): number {
  return GLYPH_HEIGHT * scale;
}

/** The top edge that centres a line of text at `scale` on `middleY`. */
export function findTextTopCentredOn(middleY: number, scale: number): number {
  return middleY - measureTextHeight(scale) / 2;
}

function drawGlyph(image: GreyImage, glyph: Glyph, left: number, top: number, style: TextStyle): void {
  glyph.forEach((row, rowIndex) => {
    row.forEach((isInk, columnIndex) => {
      if (!isInk) return;
      const cellLeft = left + columnIndex * style.scale;
      const cellTop = top + rowIndex * style.scale;
      fillRect(image, { x: cellLeft, y: cellTop, width: style.scale, height: style.scale }, style.grey);
    });
  });
}

function findGlyph(character: string): Glyph {
  const glyph = GLYPHS.get(character);
  if (!glyph) throw new Error(`The demo font has no glyph for "${character}"`);
  return glyph;
}

function parseFontSheet(sheet: string): Map<string, Glyph> {
  const lines = sheet.split("\n").filter((line) => line.trim() !== "");
  const blockLength = 1 + GLYPH_HEIGHT;
  const glyphs = new Map<string, Glyph>();
  for (let blockStart = 0; blockStart < lines.length; blockStart += blockLength) {
    const characters = lines[blockStart].trim().split(/\s+/);
    const rowsOfCells = lines.slice(blockStart + 1, blockStart + blockLength).map((line) => line.trim().split(" "));
    characters.forEach((character, glyphIndex) => {
      const rows = rowsOfCells.map((cells) => cells[glyphIndex] ?? "");
      const isWellFormed = rows.length === GLYPH_HEIGHT && rows.every((row) => row.length === GLYPH_WIDTH);
      if (!isWellFormed) throw new Error(`The glyph for "${character}" in the font sheet isn't 5×7`);
      const glyph = rows.map((row) => [...row].map((cell) => cell === "#"));
      glyphs.set(character, glyph);
    });
  }
  const blankGlyph = Array.from({ length: GLYPH_HEIGHT }, () => new Array<boolean>(GLYPH_WIDTH).fill(false));
  glyphs.set(" ", blankGlyph);
  return glyphs;
}
