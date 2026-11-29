import type { Group, Page, Picture } from '../server/readFolder.ts'
import type { ProjectData, RecentProjectSummary, StartScreenData } from '../server/server.ts'

// Talking to Screenwall's server. Its routes all start with /_screenwall/, so no project name clashes with them.

export type { Group, Page, Picture, ProjectData, RecentProjectSummary, StartScreenData }

/** A request the server answered with an error, with the message it gave. */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const API = '/_screenwall/api'

export function loadStartScreen(): Promise<StartScreenData> {
  return requestJson(`${API}/start`)
}

export function loadProject(slug: string): Promise<ProjectData> {
  return requestJson(`${API}/projects/${encodeURIComponent(slug)}`)
}

export function openFolder(folder: string): Promise<{ slug: string }> {
  return requestJson(`${API}/open`, { method: 'POST', body: { folder } })
}

export function pickFolder(): Promise<{ slug: string } | { cancelled: true }> {
  return requestJson(`${API}/pick-folder`, { method: 'POST', body: {} })
}

export function removeRecentProject(slug: string): Promise<void> {
  return requestJson(`${API}/recent/${encodeURIComponent(slug)}`, { method: 'DELETE' })
}

/** Kept alive past a page reload, so a size set just before reloading isn't lost. */
export function savePictureSize(slug: string, size: number): Promise<void> {
  return requestJson(`${API}/projects/${encodeURIComponent(slug)}/size`, { method: 'PUT', body: { size }, keepalive: true })
}

export function recordProjectOpened(slug: string): Promise<void> {
  return requestJson(`${API}/projects/${encodeURIComponent(slug)}/opened`, { method: 'POST', body: {} })
}

export function projectChangesAddress(slug: string): string {
  return `${API}/projects/${encodeURIComponent(slug)}/events`
}

/** The picture's file address. The version changes with the file, so the browser never shows an old copy. */
export function pictureFileAddress(projectSlug: string, picture: Picture): string {
  const encodedPath = picture.path.split('/').map(encodeURIComponent).join('/')
  return `/_screenwall/files/${encodeURIComponent(projectSlug)}/${encodedPath}?v=${picture.version}`
}

type RequestOptions = { method?: string; body?: unknown; keepalive?: boolean }

async function requestJson<T>(address: string, { method = 'GET', body, keepalive = false }: RequestOptions = {}): Promise<T> {
  const response = await fetch(address, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive,
  })
  if (response.status === 204) return undefined as T
  const answer = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, answer.error ?? `Screenwall answered ${response.status}.`)
  return answer as T
}
