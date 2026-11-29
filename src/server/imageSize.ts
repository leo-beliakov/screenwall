import { open } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'

// Reads a picture's pixel size from its first bytes, so the page can lay pictures out before they load.

/** A picture's size in pixels. */
export type ImageSize = { width: number; height: number }

type FileVersion = { mtimeMs: number; size: number }

const HEADER_LENGTH = 32
const JPEG_SEGMENT_LIMIT = 500
const MAX_OPEN_FILES = 16
const CACHE_LIMIT = 10_000

const cachedSizes = new Map<string, { version: string; size: ImageSize | null }>()
let openFiles = 0
const waitingForFile: (() => void)[] = []

/** The size of a PNG, JPEG, WebP or GIF file, or null if it can't be read. Cached until the file changes. */
export async function readImageSize(filePath: string, version: FileVersion): Promise<ImageSize | null> {
  const versionKey = `${version.mtimeMs}:${version.size}`
  const cached = cachedSizes.get(filePath)
  if (cached?.version === versionKey) return cached.size

  const size = await withOpenFileSlot(() => readImageSizeFromFile(filePath))
  if (cachedSizes.size >= CACHE_LIMIT) cachedSizes.clear()
  cachedSizes.set(filePath, { version: versionKey, size })
  return size
}

/** The size from the first 32 bytes of a PNG, GIF or WebP file; null for anything else, including JPEG. */
export function imageSizeFromHeader(header: Uint8Array): ImageSize | null {
  const bytes = Buffer.from(header.buffer, header.byteOffset, header.byteLength)
  const isPng = bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString('latin1', 12, 16) === 'IHDR'
  if (isPng) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }

  const isGif = bytes.length >= 10 && bytes.toString('latin1', 0, 4) === 'GIF8'
  if (isGif) return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) }

  const isWebp = bytes.length >= 30 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
  if (isWebp) return webpSizeFromHeader(bytes)

  return null
}

async function readImageSizeFromFile(filePath: string): Promise<ImageSize | null> {
  let file: FileHandle | null = null
  try {
    file = await open(filePath, 'r')
    const header = Buffer.alloc(HEADER_LENGTH)
    const { bytesRead } = await file.read(header, 0, HEADER_LENGTH, 0)
    const isJpeg = bytesRead >= 3 && header[0] === 0xff && header[1] === 0xd8
    if (isJpeg) return await readJpegSize(file)
    return imageSizeFromHeader(header.subarray(0, bytesRead))
  } catch {
    return null
  } finally {
    await file?.close()
  }
}

function webpSizeFromHeader(bytes: Buffer): ImageSize | null {
  const chunk = bytes.toString('latin1', 12, 16)
  if (chunk === 'VP8 ') {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const bits = bytes.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8X') {
    return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 }
  }
  return null
}

// A JPEG keeps its size in a "start of frame" segment, which can sit after large metadata segments, so this walks
// the segment headers instead of reading the whole file.
async function readJpegSize(file: FileHandle): Promise<ImageSize | null> {
  const segment = Buffer.alloc(9)
  let offset = 2
  for (let step = 0; step < JPEG_SEGMENT_LIMIT; step++) {
    const { bytesRead } = await file.read(segment, 0, segment.length, offset)
    if (bytesRead < 4 || segment[0] !== 0xff) return null
    const marker = segment[1]
    if (marker === 0xff) {
      offset += 1
      continue
    }
    if (isStandaloneJpegMarker(marker)) {
      offset += 2
      continue
    }
    if (isJpegStartOfFrame(marker)) {
      if (bytesRead < 9) return null
      return { width: segment.readUInt16BE(7), height: segment.readUInt16BE(5) }
    }
    const reachedImageData = marker === 0xda || marker === 0xd9
    if (reachedImageData) return null
    offset += 2 + segment.readUInt16BE(2)
  }
  return null
}

function isJpegStartOfFrame(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
}

function isStandaloneJpegMarker(marker: number): boolean {
  return marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)
}

// Opening hundreds of files at once can run out of file handles, so only a few are read at a time.
async function withOpenFileSlot<T>(read: () => Promise<T>): Promise<T> {
  if (openFiles < MAX_OPEN_FILES) openFiles++
  else await new Promise<void>((resolve) => waitingForFile.push(resolve))
  try {
    return await read()
  } finally {
    const next = waitingForFile.shift()
    if (next) next()
    else openFiles--
  }
}
