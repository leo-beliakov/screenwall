import { createHash } from 'node:crypto'
import type { Hash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

// Which Screenwall this is. A running Screenwall hands out the page it read as it started, never one rebuilt since, so
// its page always fits its server. Its version is a fingerprint of the server's code and of that page: the command
// compares a running Screenwall's version with its own, and replaces a Screenwall that runs older code.

/** The built page as read once: its HTML, and the files of its assets folder by name. */
export type BuiltPage = { html: Buffer; assets: Map<string, Buffer> }

const REPO_FOLDER = path.resolve(import.meta.dirname, '..', '..')
const SERVER_CODE_FOLDERS = ['bin', path.join('src', 'server')]
const ASSET_ADDRESS = /\/_screenwall\/assets\/([^"'?#\s]+)/g
const VERSION_LENGTH = 12
// Read as the server's code loads, so it stays the fingerprint of the code that runs, whatever changes on disk later.
const SERVER_CODE_FINGERPRINT = fingerprintServerCode()

/**
 * The page built into [pageFolder], read whole. Null when there's none, or while a build is still writing it: until
 * every asset its HTML names is there.
 */
export function readBuiltPage(pageFolder: string | null): BuiltPage | null {
  if (pageFolder === null || !existsSync(path.join(pageFolder, 'index.html'))) return null
  const html = readFileSync(path.join(pageFolder, 'index.html'))
  const assets = readAssets(path.join(pageFolder, 'assets'))
  const namedAssets = [...html.toString('utf8').matchAll(ASSET_ADDRESS)].map((match) => match[1])
  const isComplete = namedAssets.every((name) => assets.has(name))
  return isComplete ? { html, assets } : null
}

/** The version of this server's code handing out [page]. Any change to either gives another version. */
export function screenwallVersion(page: BuiltPage | null): string {
  const hash = createHash('sha256').update(SERVER_CODE_FINGERPRINT)
  if (page) {
    addFileToHash(hash, 'index.html', page.html)
    const assetsByName = [...page.assets].sort(([one], [other]) => (one < other ? -1 : 1))
    assetsByName.forEach(([name, content]) => addFileToHash(hash, name, content))
  }
  return hash.digest('hex').slice(0, VERSION_LENGTH)
}

function readAssets(assetsFolder: string): Map<string, Buffer> {
  const names = existsSync(assetsFolder) ? readdirSync(assetsFolder) : []
  const fileNames = names.filter((name) => statSync(path.join(assetsFolder, name)).isFile())
  return new Map(fileNames.map((name) => [name, readFileSync(path.join(assetsFolder, name))]))
}

// The command's and the server's own files. Tests are left out, since changing one changes nothing that runs.
function fingerprintServerCode(): string {
  const hash = createHash('sha256')
  for (const folder of SERVER_CODE_FOLDERS) {
    const folderPath = path.join(REPO_FOLDER, folder)
    const codeFiles = readdirSync(folderPath).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    for (const name of codeFiles.sort()) {
      const content = readFileSync(path.join(folderPath, name))
      addFileToHash(hash, path.join(folder, name), content)
    }
  }
  return hash.digest('hex')
}

// Each file's name and length go in before its content, so two different sets of files never hash alike.
function addFileToHash(hash: Hash, name: string, content: Buffer): void {
  hash.update(`${name}\0${content.length}\0`).update(content)
}
