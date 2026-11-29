import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Helpers for tests only: small made-up folders in the system's temp folder.

/** A made-up folder: paths ending in "/" become folders, others become files with the given content. */
export type FolderTree = Record<string, string | Uint8Array>

/** Creates a temp folder laid out as described and returns its path. */
export function makeTempFolder(tree: FolderTree = {}): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'screenwall-test-'))
  addToFolder(root, tree)
  return root
}

export function addToFolder(root: string, tree: FolderTree): void {
  for (const [relativePath, content] of Object.entries(tree)) {
    const fullPath = path.join(root, relativePath)
    if (relativePath.endsWith('/')) {
      mkdirSync(fullPath, { recursive: true })
      continue
    }
    mkdirSync(path.dirname(fullPath), { recursive: true })
    writeFileSync(fullPath, content)
  }
}

export function removeTempFolder(root: string): void {
  rmSync(root, { recursive: true, force: true })
}

export function setModifiedTime(filePath: string, time: Date): void {
  utimesSync(filePath, time, time)
}

/** The first bytes of a PNG file of the given size: enough for Screenwall to read its size. */
export function pngHeader(width: number, height: number): Uint8Array {
  const bytes = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0)
  bytes.writeUInt32BE(13, 8)
  bytes.write('IHDR', 12, 'latin1')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  bytes.set([8, 6, 0, 0, 0], 24)
  return bytes
}
