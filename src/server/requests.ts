import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

// Screenwall's addresses, and what its routes share to check a request, read it and answer it. Its routes all start
// with /_screenwall/, so no project name clashes with them.

export const ROUTE_PREFIX = '/_screenwall/'
export const API_PREFIX = '/_screenwall/api/'
export const FILES_PREFIX = '/_screenwall/files/'
export const COPIES_PREFIX = '/_screenwall/copies/'
export const ASSETS_PREFIX = '/_screenwall/assets/'

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])
const BODY_SIZE_LIMIT = 64 * 1024
const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
}

/** A request Screenwall refuses, with the status and the message to answer with. */
export class RequestError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// A web page elsewhere could point its own domain name at 127.0.0.1 to read Screenwall's answers, so Screenwall
// only answers requests addressed to localhost.
export function isAddressedToThisComputer(request: IncomingMessage): boolean {
  const host = request.headers.host
  if (!host) return false
  try {
    return LOCAL_HOSTNAMES.has(new URL(`http://${host}`).hostname)
  } catch {
    return false
  }
}

// Changes (opening folders, the folder picker) are only taken from Screenwall's own page or from programs on this
// computer, never from another site's page.
export function checkRequestComesFromThisComputer(request: IncomingMessage): void {
  const origin = request.headers.origin
  if (origin === undefined) return
  let hostname = ''
  try {
    hostname = new URL(origin).hostname
  } catch {
    hostname = ''
  }
  if (!LOCAL_HOSTNAMES.has(hostname)) throw new RequestError(403, 'Screenwall only takes changes from its own page.')
}

// Browsers remove "." and ".." from addresses before sending them, so only a tool trying to climb out of a folder
// sends them. They're refused outright rather than cleaned up.
export function hasDotSegments(rawUrl: string): boolean {
  const rawPath = rawUrl.split('?')[0]
  return rawPath.split(/[\\/]/).some((segment) => {
    const name = decodePathSegment(segment)
    return name === '.' || name === '..'
  })
}

export function checkMethodReadsOnly(request: IncomingMessage): void {
  const method = request.method ?? 'GET'
  if (method !== 'GET' && method !== 'HEAD') throw new RequestError(405, 'Only GET works here.')
}

export async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const isJson = (request.headers['content-type'] ?? '').startsWith('application/json')
  if (!isJson) throw new RequestError(415, 'Send JSON.')
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (body.length > BODY_SIZE_LIMIT) throw new RequestError(413, 'That’s too much to send.')
  }
  try {
    const parsed = JSON.parse(body)
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    throw new RequestError(400, 'That isn’t JSON.')
  }
}

export function decodePathSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

// File names from an address: no empty parts, no dot files or folders (which also rules out "." and ".."), and no
// slashes hidden in encoded form.
export function decodeFileNames(segments: string[]): string[] | null {
  const names = segments.map(decodePathSegment)
  const isSafeName = (name: string | null) =>
    name !== null && name !== '' && !name.startsWith('.') && !/[\\/\0]/.test(name)
  if (names.length === 0 || !names.every(isSafeName)) return null
  return names as string[]
}

export async function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  filePath: string,
  cacheControl: string,
): Promise<void> {
  const stats = await stat(filePath).catch(() => null)
  if (!stats?.isFile()) throw new RequestError(404, 'Not found.')
  const etag = `"${Math.trunc(stats.mtimeMs).toString(36)}-${stats.size.toString(36)}"`
  const headers = { 'Cache-Control': cacheControl, ETag: etag, 'X-Content-Type-Options': 'nosniff' }
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, headers).end()
    return
  }
  const contentType = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
  response.writeHead(200, { ...headers, 'Content-Type': contentType, 'Content-Length': stats.size })
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  await pipeline(createReadStream(filePath), response).catch(() => response.destroy())
}

// A file kept in memory, like the page and its assets as read when Screenwall started. The caller gives its ETag,
// which must change whenever the file does.
export function sendFileFromMemory(
  request: IncomingMessage,
  response: ServerResponse,
  file: { name: string; content: Buffer },
  cacheControl: string,
  etag: string,
): void {
  const headers = { 'Cache-Control': cacheControl, ETag: etag, 'X-Content-Type-Options': 'nosniff' }
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, headers).end()
    return
  }
  const contentType = CONTENT_TYPES[path.extname(file.name).toLowerCase()] ?? 'application/octet-stream'
  response.writeHead(200, { ...headers, 'Content-Type': contentType, 'Content-Length': file.content.length })
  response.end(request.method === 'HEAD' ? undefined : file.content)
}

export function sendJson(response: ServerResponse, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(body)
}

export function sendNoContent(response: ServerResponse): void {
  response.writeHead(204, { 'Cache-Control': 'no-store' }).end()
}
