import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { readBuiltPage, screenwallVersion } from './codeVersion.ts'
import type { BuiltPage } from './codeVersion.ts'
import {
  ASSETS_PREFIX,
  checkMethodReadsOnly,
  decodeFileNames,
  RequestError,
  ROUTE_PREFIX,
  sendFileFromMemory,
} from './requests.ts'
import { VERSION_META_NAME } from './versionTags.ts'

// Screenwall's own page, handed out as it was built when Screenwall started, so it always fits this server. The page
// names this Screenwall's version, so it can tell once another Screenwall answers it.

/** Hands out the page read as Screenwall started, and knows the version of that page and of the server's code. */
export type BuiltPageRoutes = {
  version: string
  servePage(request: IncomingMessage, response: ServerResponse, url: URL): void
  servePageAsset(request: IncomingMessage, response: ServerResponse, url: URL): void
}

const REPO_FOLDER = path.resolve(import.meta.dirname, '..', '..')

export function createBuiltPageRoutes(pageFolder: string | null): BuiltPageRoutes {
  const pageAsBuilt = readBuiltPage(pageFolder)
  const version = screenwallVersion(pageAsBuilt)
  const page = pageAsBuilt && { html: htmlNamingVersion(pageAsBuilt.html, version), assets: pageAsBuilt.assets }
  // The page and its assets only change along with the version.
  const pageEtag = `"${version}"`

  return { version, servePage, servePageAsset }

  function servePage(request: IncomingMessage, response: ServerResponse, url: URL): void {
    checkMethodReadsOnly(request)
    if (url.pathname.startsWith(ROUTE_PREFIX)) throw new RequestError(404, 'Not found.')
    const builtPage = pageOrNotBuilt()
    sendFileFromMemory(request, response, { name: 'index.html', content: builtPage.html }, 'no-cache', pageEtag)
  }

  // Assets are only ever the ones read as Screenwall started, so nothing outside them can be asked for.
  function servePageAsset(request: IncomingMessage, response: ServerResponse, url: URL): void {
    checkMethodReadsOnly(request)
    const builtPage = pageOrNotBuilt()
    const fileNames = decodeFileNames(url.pathname.slice(ASSETS_PREFIX.length).split('/'))
    const assetName = fileNames?.join('/') ?? ''
    const asset = builtPage.assets.get(assetName)
    if (!asset) throw new RequestError(404, 'Not found.')
    const file = { name: assetName, content: asset }
    sendFileFromMemory(request, response, file, 'public, max-age=31536000, immutable', pageEtag)
  }

  function pageOrNotBuilt(): BuiltPage {
    if (page) return page
    const howToBuild = `Run "npm run build" in ${REPO_FOLDER}, then start Screenwall again.`
    throw new RequestError(503, `Screenwall’s page wasn’t built when it started. ${howToBuild}`)
  }
}

// The page reads from this which Screenwall handed it out, and reloads once another one answers it.
function htmlNamingVersion(html: Buffer, version: string): Buffer {
  const versionTag = `<meta name="${VERSION_META_NAME}" content="${version}" />`
  return Buffer.from(html.toString('utf8').replace('</head>', `  ${versionTag}\n  </head>`))
}
