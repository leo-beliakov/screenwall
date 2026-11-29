import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { imageSizeFromHeader, readImageSize } from './imageSize.ts'
import { makeTempFolder, pngHeader, removeTempFolder } from './testFolders.ts'

const createdFolders: string[] = []

afterEach(() => {
  createdFolders.splice(0).forEach(removeTempFolder)
})

function gifHeader(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(13)
  bytes.write('GIF89a', 0, 'latin1')
  bytes.writeUInt16LE(width, 6)
  bytes.writeUInt16LE(height, 8)
  return bytes
}

function webpHeader(chunk: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number): Buffer {
  const bytes = Buffer.alloc(32)
  bytes.write('RIFF', 0, 'latin1')
  bytes.write('WEBP', 8, 'latin1')
  bytes.write(chunk, 12, 'latin1')
  if (chunk === 'VP8 ') {
    bytes.set([0x9d, 0x01, 0x2a], 23)
    bytes.writeUInt16LE(width, 26)
    bytes.writeUInt16LE(height, 28)
  }
  if (chunk === 'VP8L') {
    bytes[20] = 0x2f
    bytes.writeUInt32LE(((width - 1) | ((height - 1) << 14)) >>> 0, 21)
  }
  if (chunk === 'VP8X') {
    bytes.writeUIntLE(width - 1, 24, 3)
    bytes.writeUIntLE(height - 1, 27, 3)
  }
  return bytes
}

// A JPEG with a metadata segment before its size, the way cameras and some tools write them.
function jpegBytes(width: number, height: number): Buffer {
  const startOfImage = Buffer.from([0xff, 0xd8])
  const metadata = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x12]), Buffer.alloc(16, 0x41)])
  const startOfFrame = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff])
  return Buffer.concat([startOfImage, metadata, startOfFrame, Buffer.alloc(16)])
}

describe('imageSizeFromHeader', () => {
  it('reads PNG, GIF and the three kinds of WebP', () => {
    expect(imageSizeFromHeader(pngHeader(1080, 2400))).toEqual({ width: 1080, height: 2400 })
    expect(imageSizeFromHeader(gifHeader(320, 640))).toEqual({ width: 320, height: 640 })
    expect(imageSizeFromHeader(webpHeader('VP8 ', 960, 600))).toEqual({ width: 960, height: 600 })
    expect(imageSizeFromHeader(webpHeader('VP8L', 2560, 1600))).toEqual({ width: 2560, height: 1600 })
    expect(imageSizeFromHeader(webpHeader('VP8X', 4000, 3000))).toEqual({ width: 4000, height: 3000 })
  })

  it('returns null for anything else', () => {
    expect(imageSizeFromHeader(Buffer.from('hello, not a picture at all, really'))).toBeNull()
    expect(imageSizeFromHeader(new Uint8Array(0))).toBeNull()
  })
})

describe('readImageSize', () => {
  it('walks past JPEG metadata to find the size', async () => {
    const root = makeTempFolder({ 'photo.jpg': jpegBytes(1440, 900) })
    createdFolders.push(root)

    const size = await readImageSize(path.join(root, 'photo.jpg'), { mtimeMs: 1, size: 1 })

    expect(size).toEqual({ width: 1440, height: 900 })
  })

  it('returns null for a missing or truncated file', async () => {
    const root = makeTempFolder({ 'cut.jpg': Buffer.from([0xff, 0xd8, 0xff]) })
    createdFolders.push(root)

    expect(await readImageSize(path.join(root, 'cut.jpg'), { mtimeMs: 1, size: 3 })).toBeNull()
    expect(await readImageSize(path.join(root, 'missing.png'), { mtimeMs: 1, size: 3 })).toBeNull()
  })
})
