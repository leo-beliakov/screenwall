import { useSyncExternalStore } from 'react'

// Every page has its own address: /<project>/<page>, plus /<group>/<picture> (or just /<picture> for a loose one)
// while a picture is open large, plus ?comment=<id> while a comment's card is open.

/** Where the address points. */
export type Route = { screen: 'start' } | ProjectRoute

export type ProjectRoute = {
  screen: 'project'
  project: string
  page: string | null
  group: string | null
  picture: string | null
  comment: string | null
}

/** Kept in the browser's history entry, so a reload keeps it too. */
export type HistoryState = { notice?: string; openedFromPage?: boolean } | null

const listeners = new Set<() => void>()

export function parseRoute(address: string): Route {
  const url = new URL(address, window.location.origin)
  const parts = url.pathname.split('/').filter(Boolean).map(decodePart)
  if (parts.length === 0) return { screen: 'start' }
  const [project, page = null, ...rest] = parts
  const picture = rest.length === 0 ? null : rest[rest.length - 1]
  const group = rest.length >= 2 ? rest[0] : null
  return { screen: 'project', project, page, group, picture, comment: url.searchParams.get('comment') }
}

export function addressOf(...parts: string[]): string {
  return `/${parts.map(encodeURIComponent).join('/')}`
}

/** The address with a comment's card open. */
export function withComment(address: string, commentId: string): string {
  return `${address}?comment=${encodeURIComponent(commentId)}`
}

export function navigate(address: string, { replace = false, state = null }: { replace?: boolean; state?: HistoryState } = {}): void {
  if (replace) window.history.replaceState(state, '', address)
  else window.history.pushState(state, '', address)
  listeners.forEach((listener) => listener())
}

export function historyState(): HistoryState {
  return window.history.state as HistoryState
}

/** The address shown in the browser, without the site: path and query. */
export function useLocationAddress(): string {
  return useSyncExternalStore(subscribeToLocation, () => window.location.pathname + window.location.search)
}

/** A left click without modifier keys stays in this tab; any other click lets the browser open a new tab. */
export function isPlainLeftClick(event: React.MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

function subscribeToLocation(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}
