import type { GreyImage } from "./draw.ts";
import { LsbFirstBitWriter } from "./bits.ts";

const GREY_COUNT = 16;
const GREY_STEP = 255 / (GREY_COUNT - 1);
const MIN_CODE_SIZE = 4;
const CODE_LIMIT = 4096;
const MAX_SUB_BLOCK_LENGTH = 255;

// Byte values from the GIF89a spec.
const EXTENSION_INTRODUCER = 0x21;
const APPLICATION_LABEL = 0xff;
const GRAPHIC_CONTROL_LABEL = 0xf9;
const IMAGE_SEPARATOR = 0x2c;
const TRAILER = 0x3b;
const BLOCK_TERMINATOR = 0x00;
const HAS_GLOBAL_COLOUR_TABLE = 0x80;
const COLOUR_RESOLUTION_OF_4_BITS = 3 << 4;
const GLOBAL_TABLE_OF_16_COLOURS = 3; // the table holds 2 ** (3 + 1) colours
const LEAVE_FRAME_IN_PLACE = 1 << 2; // disposal method 1
const LOOP_FOREVER = 0;

/** Encodes same-sized frames as a looping animated GIF in 16 greys; `delay` is in hundredths of a second. */
export function encodeAnimatedGreyGif(frames: GreyImage[], delay: number): Buffer {
  const { width, height } = frames[0];
  const hasMixedSizes = frames.some((frame) => frame.width !== width || frame.height !== height);
  if (hasMixedSizes) throw new Error("Every frame of a GIF must have the same size");
  const encodedFrames = frames.flatMap((frame) => [
    createGraphicControlExtension(delay),
    createImageDescriptor(width, height),
    createImageData(frame),
  ]);
  return Buffer.concat([
    Buffer.from("GIF89a", "ascii"),
    createLogicalScreenDescriptor(width, height),
    createGreyColourTable(),
    createLoopForeverExtension(),
    ...encodedFrames,
    Uint8Array.of(TRAILER),
  ]);
}

function createLogicalScreenDescriptor(width: number, height: number): Buffer {
  const descriptor = Buffer.alloc(7);
  descriptor.writeUInt16LE(width, 0);
  descriptor.writeUInt16LE(height, 2);
  descriptor[4] = HAS_GLOBAL_COLOUR_TABLE | COLOUR_RESOLUTION_OF_4_BITS | GLOBAL_TABLE_OF_16_COLOURS;
  // Byte 5, the background colour index, and byte 6, the pixel aspect ratio, stay 0.
  return descriptor;
}

function createGreyColourTable(): Uint8Array {
  const table = new Uint8Array(GREY_COUNT * 3);
  for (let index = 0; index < GREY_COUNT; index++) {
    const grey = index * GREY_STEP;
    table.set([grey, grey, grey], index * 3);
  }
  return table;
}

function createLoopForeverExtension(): Buffer {
  const identifier = Buffer.from("NETSCAPE2.0", "ascii");
  const loopSubBlock = Buffer.alloc(5);
  loopSubBlock[0] = 3; // sub-block length
  loopSubBlock[1] = 1; // sub-block ID: loop count
  loopSubBlock.writeUInt16LE(LOOP_FOREVER, 2);
  // Byte 4, the block terminator, stays 0.
  const introducer = Uint8Array.of(EXTENSION_INTRODUCER, APPLICATION_LABEL, identifier.length);
  return Buffer.concat([introducer, identifier, loopSubBlock]);
}

function createGraphicControlExtension(delay: number): Buffer {
  const extension = Buffer.alloc(8);
  extension[0] = EXTENSION_INTRODUCER;
  extension[1] = GRAPHIC_CONTROL_LABEL;
  extension[2] = 4; // block size
  extension[3] = LEAVE_FRAME_IN_PLACE; // no transparency, no waiting for user input
  extension.writeUInt16LE(delay, 4);
  // Byte 6, the transparent colour index, and byte 7, the block terminator, stay 0.
  return extension;
}

function createImageDescriptor(width: number, height: number): Buffer {
  const descriptor = Buffer.alloc(10);
  descriptor[0] = IMAGE_SEPARATOR;
  // Bytes 1 to 4, the frame's left and top edges, stay 0.
  descriptor.writeUInt16LE(width, 5);
  descriptor.writeUInt16LE(height, 7);
  // Byte 9 stays 0: no local colour table, not interlaced.
  return descriptor;
}

function createImageData(frame: GreyImage): Buffer {
  const paletteIndexes = frame.pixels.map((grey) => Math.round(grey / GREY_STEP));
  const compressedIndexes = compressWithLzw(paletteIndexes);
  return Buffer.concat([Uint8Array.of(MIN_CODE_SIZE), splitIntoSubBlocks(compressedIndexes)]);
}

// GIF's LZW with growing code sizes, following omggif's encoder.
function compressWithLzw(indexes: Uint8Array): Uint8Array {
  const clearCode = 1 << MIN_CODE_SIZE;
  const endCode = clearCode + 1;
  const firstFreeCode = endCode + 1;
  const codeTable = new Map<number, number>(); // (prefix code << 8 | next index) → code
  const bits = new LsbFirstBitWriter();
  let codeSize = MIN_CODE_SIZE + 1;
  let nextCode = firstFreeCode;
  let prefixCode = indexes[0];
  bits.writeBits(clearCode, codeSize);
  for (let position = 1; position < indexes.length; position++) {
    const index = indexes[position];
    const key = (prefixCode << 8) | index;
    const knownCode = codeTable.get(key);
    if (knownCode !== undefined) {
      prefixCode = knownCode;
      continue;
    }
    bits.writeBits(prefixCode, codeSize);
    const isTableFull = nextCode === CODE_LIMIT;
    if (isTableFull) {
      bits.writeBits(clearCode, codeSize);
      codeSize = MIN_CODE_SIZE + 1;
      nextCode = firstFreeCode;
      codeTable.clear();
    } else {
      const needsWiderCodes = nextCode >= 1 << codeSize;
      if (needsWiderCodes) codeSize++;
      codeTable.set(key, nextCode++);
    }
    prefixCode = index;
  }
  bits.writeBits(prefixCode, codeSize);
  bits.writeBits(endCode, codeSize);
  return bits.toBytes();
}

function splitIntoSubBlocks(bytes: Uint8Array): Buffer {
  const parts: Uint8Array[] = [];
  for (let start = 0; start < bytes.length; start += MAX_SUB_BLOCK_LENGTH) {
    const subBlock = bytes.subarray(start, start + MAX_SUB_BLOCK_LENGTH);
    parts.push(Uint8Array.of(subBlock.length), subBlock);
  }
  parts.push(Uint8Array.of(BLOCK_TERMINATOR));
  return Buffer.concat(parts);
}
