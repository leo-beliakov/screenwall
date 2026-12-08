import { afterAll, describe, expect, it } from 'vitest'
import { readBuiltPage, screenwallVersion } from './codeVersion.ts'
import { makeTempFolder, removeTempFolder } from './testFolders.ts'
import type { FolderTree } from './testFolders.ts'

const PAGE_HTML = '<!doctype html><html><head><script src="/_screenwall/assets/index-1.js"></script></head></html>'
const BUILT_PAGE: FolderTree = { 'index.html': PAGE_HTML, 'assets/index-1.js': 'code' }

const pageFolders: string[] = []

afterAll(() => pageFolders.forEach(removeTempFolder))

function makePageFolder(tree: FolderTree): string {
  const folder = makeTempFolder(tree)
  pageFolders.push(folder)
  return folder
}

describe('the built page', () => {
  it('is read whole, with every file of its assets folder', () => {
    const page = readBuiltPage(makePageFolder({ ...BUILT_PAGE, 'assets/index-1.css': 'style' }))

    expect(page?.html.toString()).toBe(PAGE_HTML)
    expect([...(page?.assets.keys() ?? [])].sort()).toEqual(['index-1.css', 'index-1.js'])
  })

  it('isn’t there until a build has written every asset its HTML names', () => {
    const halfWritten = makePageFolder({ 'index.html': PAGE_HTML })
    const notBuilt = makePageFolder({})

    expect(readBuiltPage(halfWritten)).toBeNull()
    expect(readBuiltPage(notBuilt)).toBeNull()
    expect(readBuiltPage(null)).toBeNull()
  })
})

describe('the version', () => {
  it('stays the same for the same page, and changes with any of its files', () => {
    const page = readBuiltPage(makePageFolder(BUILT_PAGE))
    const samePage = readBuiltPage(makePageFolder(BUILT_PAGE))
    const otherCode = readBuiltPage(makePageFolder({ ...BUILT_PAGE, 'assets/index-1.js': 'other code' }))
    const oneMoreAsset = readBuiltPage(makePageFolder({ ...BUILT_PAGE, 'assets/font.woff2': 'font' }))

    expect(screenwallVersion(samePage)).toBe(screenwallVersion(page))
    expect(screenwallVersion(otherCode)).not.toBe(screenwallVersion(page))
    expect(screenwallVersion(oneMoreAsset)).not.toBe(screenwallVersion(page))
    expect(screenwallVersion(null)).not.toBe(screenwallVersion(page))
  })
})
