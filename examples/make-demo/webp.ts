import type { GreyImage } from "./draw.ts";
import { LsbFirstBitWriter } from "./bits.ts";
import { BLACK, WHITE } from "./draw.ts";

const VP8L_SIGNATURE = 0x2f;
const SUBTRACT_GREEN_TRANSFORM = 2;

/** Encodes a pure black-and-white picture as a lossless WebP (VP8L) at one bit per pixel. */
export function encodeBlackAndWhiteWebp(image: GreyImage): Buffer {
  const hasOtherGreys = image.pixels.some((grey) => grey !== BLACK && grey !== WHITE);
  if (hasOtherGreys) throw new Error("A black-and-white WebP can only hold black and white pixels");
  const payload = encodeLosslessBitstream(image);
  return wrapInRiffContainer(payload);
}

// After the subtract-green transform, red and blue are always 0 and alpha always 255, so their prefix codes have a
// single symbol and take no bits. Green alone carries each pixel: bit 0 is black, bit 1 is white.
function encodeLosslessBitstream(image: GreyImage): Uint8Array {
  const bits = new LsbFirstBitWriter();
  writeImageHeader(bits, image);
  writeSubtractGreenTransform(bits);
  bits.writeBits(0, 1); // no colour cache
  bits.writeBits(0, 1); // no meta prefix codes
  writeSimplePrefixCode(bits, [0, 255]); // green
  writeSimplePrefixCode(bits, [0]); // red
  writeSimplePrefixCode(bits, [0]); // blue
  writeSimplePrefixCode(bits, [255]); // alpha
  writeSimplePrefixCode(bits, [0]); // distance, never used
  for (const grey of image.pixels) {
    const isWhite = grey === WHITE;
    bits.writeBits(isWhite ? 1 : 0, 1);
  }
  return bits.toBytes();
}

function writeImageHeader(bits: LsbFirstBitWriter, image: GreyImage): void {
  bits.writeBits(VP8L_SIGNATURE, 8);
  bits.writeBits(image.width - 1, 14);
  bits.writeBits(image.height - 1, 14);
  bits.writeBits(0, 1); // alpha_is_used
  bits.writeBits(0, 3); // version
}

function writeSubtractGreenTransform(bits: LsbFirstBitWriter): void {
  bits.writeBits(1, 1); // a transform follows
  bits.writeBits(SUBTRACT_GREEN_TRANSFORM, 2);
  bits.writeBits(0, 1); // no more transforms
}

// A simple prefix code of one or two symbols: the first in 1 bit when it's 0 or 1, otherwise in 8; the second in 8.
function writeSimplePrefixCode(bits: LsbFirstBitWriter, symbols: number[]): void {
  const [firstSymbol, secondSymbol] = symbols;
  const isFirstSymbolEightBits = firstSymbol > 1;
  bits.writeBits(1, 1); // simple code
  bits.writeBits(symbols.length - 1, 1);
  bits.writeBits(isFirstSymbolEightBits ? 1 : 0, 1);
  bits.writeBits(firstSymbol, isFirstSymbolEightBits ? 8 : 1);
  if (secondSymbol !== undefined) bits.writeBits(secondSymbol, 8);
}

function wrapInRiffContainer(payload: Uint8Array): Buffer {
  const padding = new Uint8Array(payload.length % 2); // RIFF chunks have an even size
  const chunkHeader = Buffer.alloc(8);
  chunkHeader.write("VP8L", 0, "ascii");
  chunkHeader.writeUInt32LE(payload.length, 4);
  const riffHeader = Buffer.alloc(12);
  const sizeAfterRiffSize = 4 + chunkHeader.length + payload.length + padding.length; // "WEBP" and the chunk
  riffHeader.write("RIFF", 0, "ascii");
  riffHeader.writeUInt32LE(sizeAfterRiffSize, 4);
  riffHeader.write("WEBP", 8, "ascii");
  return Buffer.concat([riffHeader, chunkHeader, payload, padding]);
}
