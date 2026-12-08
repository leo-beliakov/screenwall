import type { ServerResponse } from 'node:http'
import type { OpenTabs } from './openTabs.ts'
import { RequestError, sendNoContent } from './requests.ts'

// What tells Screenwall when to stop: its tabs check in while they're open and say goodbye as they close, so it stops
// once none is left (the rules are in openTabs.ts), and a Screenwall on newer code can ask it to make way.

const TAB_ID_PATTERN = /^[a-z0-9-]{8,64}$/

// POST tabs          a tab is on its way: the command sends this as it opens one
// PUT tabs/<id>      this tab is open: each tab sends this every half minute, also from the background
// DELETE tabs/<id>   this tab is closing
export function answerTabRequest(
  response: ServerResponse,
  openTabs: OpenTabs | null,
  tabId: string | null | undefined,
  method: string,
): void {
  if (tabId === undefined && method === 'POST') openTabs?.expectTab()
  else if (tabId === undefined) throw new RequestError(404, 'Not found.')
  else if (tabId === null || !TAB_ID_PATTERN.test(tabId)) throw new RequestError(400, 'That isn’t a tab’s id.')
  else if (method === 'PUT') openTabs?.tabCheckedIn(tabId)
  else if (method === 'DELETE') openTabs?.tabClosed(tabId)
  else throw new RequestError(404, 'Not found.')
  sendNoContent(response)
}

// The command asks this when it finds this Screenwall running other code. It stops once the answer is out, which
// frees the port for the command's own, and its tabs reconnect to that one. Without `onStopAsked`, it refuses.
export function stopToMakeWay(response: ServerResponse, onStopAsked: (() => void) | undefined): void {
  if (!onStopAsked) throw new RequestError(404, 'Not found.')
  response.on('finish', onStopAsked)
  sendNoContent(response)
}
