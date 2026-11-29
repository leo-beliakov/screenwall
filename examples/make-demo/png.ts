import zlib from "node:zlib";
import type { GreyImage } from "./draw.ts";

const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const BIT_DEPTH = 8;
const GREYSCALE_COLOUR_TYPE = 0;
const NO_FILTER = 0;

/** Encodes a picture as an 8-bit greyscale PNG: unfiltered rows, deflated at level 9. */
export function encodeGreyscalePng(image: GreyImage): Buffer {
  const header = createImageHeader(image);
  const rows = prefixEachRowWithNoFilter(image);
  const compressedRows = zlib.deflateSync(rows, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    createChunk("IHDR", header),
    createChunk("IDAT", compressedRows),
    createChunk("IEND", new Uint8Array(0)),
  ]);
}

function createImageHeader(image: GreyImage): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header[8] = BIT_DEPTH;
  header[9] = GREYSCALE_COLOUR_TYPE;
  // Bytes 10 to 12 stay 0: deflate compression, standard filter method, no interlacing.
  return header;
}

function prefixEachRowWithNoFilter(image: GreyImage): Buffer {
  const rowLength = 1 + image.width;
  const rows = Buffer.alloc(rowLength * image.height);
  for (let y = 0; y < image.height; y++) {
    const pixelRow = image.pixels.subarray(y * image.width, (y + 1) * image.width);
    rows[y * rowLength] = NO_FILTER;
    rows.set(pixelRow, y * rowLength + 1);
  }
  return rows;
}

function createChunk(type: string, data: Uint8Array): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(zlib.crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
}
