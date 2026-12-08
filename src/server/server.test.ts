import { rmSync, symlinkSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { OutgoingHttpHeaders } from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { commentToken } from './comments.ts'
import type { ShownComment } from './comments.ts'
import { createCommentStore } from './commentStore.ts'
import type { ProjectData } from './projectData.ts'
import { startScreenwallServer } from './server.ts'
import type { RunningScreenwall, ScreenwallOptions } from './server.ts'
import { addToFolder, makeTempFolder, pngHeader, removeTempFolder } from './testFolders.ts'

const SECRET = 'TOP SECRET CONTENT'

let running: RunningScreenwall
let workFolder: string
let repoFolder: string
let outsideFolder: string
let slug: string

beforeAll(async () => {
  workFolder = makeTempFolder({ 'page/index.html': pageLoading('index.js'), 'page/assets/index.js': 'the page' })
  outsideFolder = makeTempFolder({ 'secret.png': SECRET, 'secret.txt': SECRET, 'note.md': SECRET })
  repoFolder = makeTempFolder({
    'logo.png': SECRET,
    'screenwall/1_current/note.md': 'Page note',
    'screenwall/1_current/1_home/1_empty.png': pngHeader(1080, 2400),
    'screenwall/1_current/1_home/notes.txt': SECRET,
    'screenwall/1_current/1_home/.hidden.png': SECRET,
    'screenwall/1_current/1_home/old/1_skipped.png': 'skipped but inside',
    'screenwall/secret.txt': SECRET,
  })
  const homeFolder = path.join(repoFolder, 'screenwall/1_current/1_home')
  symlinkSync(path.join(outsideFolder, 'secret.png'), path.join(homeFolder, '2_link_outside.png'))
  symlinkSync(path.join(repoFolder, 'screenwall/secret.txt'), path.join(homeFolder, '3_text_in_disguise.png'))
  symlinkSync(outsideFolder, path.join(repoFolder, 'screenwall/2_outside_page'))

  running = await startScreenwallServer(
    {
      settingsFile: path.join(workFolder, 'settings.json'),
      pageFolder: path.join(workFolder, 'page'),
      guideFile: path.join(workFolder, 'guide.md'),
    },
    0,
  )
  slug = (await running.screenwall.openFolder(repoFolder)).slug
})

afterAll(() => {
  running.close()
  ;[workFolder, outsideFolder, repoFolder].forEach(removeTempFolder)
})

type RawResponse = { status: number; contentType: string; body: string }

// Sends the path exactly as written, without the clean-up `fetch` does, the way an attacker's tool would.
function sendRawRequest(rawPath: string, headers: OutgoingHttpHeaders = {}, method = 'GET'): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port: running.port, path: rawPath, method, headers },
      (response) => {
        let body = ''
        response.setEncoding('latin1')
        response.on('data', (chunk) => (body += chunk))
        response.on('end', () =>
          resolve({ status: response.statusCode ?? 0, contentType: response.headers['content-type'] ?? '', body }),
        )
      },
    )
    request.on('error', reject)
    request.end()
  })
}

// A built page's HTML, the way Vite writes it: it names the asset that holds its code.
function pageLoading(assetName: string): string {
  const script = `<script type="module" src="/_screenwall/assets/${assetName}"></script>`
  return `<!doctype html><html><head><title>Screenwall</title>${script}</head><body></body></html>`
}

function optionsWithPageIn(pageFolder: string): ScreenwallOptions {
  return {
    settingsFile: path.join(workFolder, 'settings.json'),
    pageFolder,
    guideFile: path.join(workFolder, 'guide.md'),
  }
}

function fileAddress(...names: string[]): string {
  return `/_screenwall/files/${encodeURIComponent(slug)}/${names.join('/')}`
}

function findNetworkAddress(): string | undefined {
  const addresses = Object.values(os.networkInterfaces()).flat()
  return addresses.find((address) => address?.family === 'IPv4' && !address.internal)?.address
}

function canConnect(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port, timeout: 1_000 })
    socket.on('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.on('error', () => resolve(false))
    socket.on('timeout', () => {
      socket.destroy()
      resolve(false)
    })
  })
}

describe('who can reach Screenwall', () => {
  it('listens on 127.0.0.1 only', () => {
    expect(running.server.address()).toMatchObject({ address: '127.0.0.1' })
  })

  const networkAddress = findNetworkAddress()
  it.skipIf(networkAddress === undefined)('can’t be reached through the computer’s network address', async () => {
    expect(await canConnect('127.0.0.1', running.port)).toBe(true)
    expect(await canConnect(networkAddress as string, running.port)).toBe(false)
  })

  it('only answers requests addressed to localhost', async () => {
    const rebound = await sendRawRequest(fileAddress('1_current', '1_home', '1_empty.png'), {
      host: `evil.example:${running.port}`,
    })
    const local = await sendRawRequest(fileAddress('1_current', '1_home', '1_empty.png'), {
      host: `localhost:${running.port}`,
    })

    expect(rebound.status).toBe(403)
    expect(local.status).toBe(200)
  })

  it('refuses changes sent from another site’s page', async () => {
    const response = await fetch(`http://127.0.0.1:${running.port}/_screenwall/api/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ folder: outsideFolder }),
    })

    expect(response.status).toBe(403)
  })

  it('refuses changes that aren’t sent as JSON, which other sites could send without asking', async () => {
    const response = await fetch(`http://127.0.0.1:${running.port}/_screenwall/api/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ folder: outsideFolder }),
    })

    expect(response.status).toBe(415)
  })
})

describe('which files Screenwall hands out', () => {
  it('hands out pictures and notes inside an opened pictures folder', async () => {
    const picture = await sendRawRequest(fileAddress('1_current', '1_home', '1_empty.png'))
    const note = await sendRawRequest(fileAddress('1_current', 'note.md'))
    const skippedPicture = await sendRawRequest(fileAddress('1_current', '1_home', 'old', '1_skipped.png'))

    expect(picture).toMatchObject({ status: 200, contentType: 'image/png' })
    expect(note).toMatchObject({ status: 200, body: 'Page note' })
    expect(skippedPicture.status).toBe(200)
  })

  it.each([
    ['a picture outside the pictures folder, in the opened folder', ['..', 'logo.png']],
    ['a file outside, reached with ..', ['..', '..', '..', '..', '..', '..', '..', 'etc', 'passwd']],
    ['a file outside, with encoded dots', ['%2e%2e', '%2e%2e', 'logo.png']],
    ['a file outside, with an encoded slash', ['..%2flogo.png']],
    ['a file outside, with backslashes', ['..\\..\\logo.png']],
    ['an absolute path', ['', 'etc', 'passwd']],
    ['a link that leads outside', ['1_current', '1_home', '2_link_outside.png']],
    ['a folder link that leads outside', ['2_outside_page', 'secret.png']],
    ['a link named like a picture that leads to a text file', ['1_current', '1_home', '3_text_in_disguise.png']],
    ['a file that isn’t a picture or a note', ['secret.txt']],
    ['a text file in a group', ['1_current', '1_home', 'notes.txt']],
    ['a dot file', ['1_current', '1_home', '.hidden.png']],
  ])('never hands out %s', async (_description, names) => {
    const response = await sendRawRequest(fileAddress(...names))

    expect(response.body).not.toContain(SECRET)
    expect(response.status).not.toBe(200)
  })

  it('never hands out files of a project that isn’t open', async () => {
    const response = await sendRawRequest(`/_screenwall/files/unknown/secret.png`)

    expect(response.status).toBe(404)
  })

  it('never serves a file from outside through the page or its assets', async () => {
    const throughAssets = await sendRawRequest('/_screenwall/assets/../../../logo.png')
    const throughPage = await sendRawRequest(`/../../../../../../..${outsideFolder}/secret.txt`)

    expect(throughAssets.body).not.toContain(SECRET)
    expect(throughPage.body).not.toContain(SECRET)
  })

  it('hands out pictures from a pictures folder that is itself a link', async () => {
    const realPictures = makeTempFolder({ '1_p/1_g/1_a.png': pngHeader(10, 10) })
    const linkedRepo = makeTempFolder({})
    symlinkSync(realPictures, path.join(linkedRepo, 'screenwall'))
    const linkedSlug = (await running.screenwall.openFolder(linkedRepo)).slug

    const response = await sendRawRequest(`/_screenwall/files/${linkedSlug}/1_p/1_g/1_a.png`)

    expect(response.status).toBe(200)
    removeTempFolder(realPictures)
    removeTempFolder(linkedRepo)
  })
})

describe('the page Screenwall started with', () => {
  it('keeps handing out the page it read as it started, after the page is built again', async () => {
    const pageFolder = makeTempFolder({ 'index.html': pageLoading('first.js'), 'assets/first.js': 'first build' })
    const started = await startScreenwallServer(optionsWithPageIn(pageFolder), 0)
    const address = `http://127.0.0.1:${started.port}`

    try {
      rmSync(path.join(pageFolder, 'assets'), { recursive: true })
      addToFolder(pageFolder, { 'index.html': pageLoading('second.js'), 'assets/second.js': 'second build' })
      const page = await fetch(`${address}/android`)
      const firstAsset = await fetch(`${address}/_screenwall/assets/first.js`)
      const secondAsset = await fetch(`${address}/_screenwall/assets/second.js`)

      expect(await page.text()).toContain('first.js')
      expect(await firstAsset.text()).toBe('first build')
      expect(secondAsset.status).toBe(404)
    } finally {
      started.close()
      removeTempFolder(pageFolder)
    }
  })

  it('names its version in the page it hands out and in every answer', async () => {
    const address = `http://127.0.0.1:${running.port}`
    const version = running.screenwall.version

    const page = await fetch(`${address}/`)
    const hello = await fetch(`${address}/_screenwall/api/hello`)
    const unchangedPage = await fetch(`${address}/`, { headers: { 'If-None-Match': `"${version}"` } })

    expect(version).toMatch(/^[0-9a-f]{12}$/)
    expect(await page.text()).toContain(`<meta name="screenwall-version" content="${version}" />`)
    expect(await hello.json()).toEqual({ app: 'screenwall', version })
    expect([page, hello].map((answer) => answer.headers.get('X-Screenwall-Version'))).toEqual([version, version])
    expect(unchangedPage.status).toBe(304)
  })

  it('says how to build its page when there was none as it started', async () => {
    const started = await startScreenwallServer(optionsWithPageIn(path.join(workFolder, 'no-page')), 0)

    try {
      const page = await fetch(`http://127.0.0.1:${started.port}/`)

      expect(page.status).toBe(503)
      expect(await page.text()).toContain('npm run build')
    } finally {
      started.close()
    }
  })
})

describe('projects', () => {
  it('reads an opened project with its pages', async () => {
    const response = await fetch(`http://127.0.0.1:${running.port}/_screenwall/api/projects/${slug}`)
    const project = await response.json()

    expect(project).toMatchObject({ slug, folderExists: true, copyPathPrefix: 'screenwall/', pictureSize: 25 })
    expect(project.pages.map((page: { label: string }) => page.label)).toEqual(['Current'])
  })

  it('answers 404 for a project it doesn’t know', async () => {
    const response = await fetch(`http://127.0.0.1:${running.port}/_screenwall/api/projects/nothing-here`)

    expect(response.status).toBe(404)
    expect((await response.json()).error).toContain('nothing-here')
  })

  it('tells an open page when a picture changes', async () => {
    const controller = new AbortController()
    const events = await fetch(`http://127.0.0.1:${running.port}/_screenwall/api/projects/${slug}/events`, {
      signal: controller.signal,
    })
    const reader = (events.body as ReadableStream<Uint8Array>).getReader()
    await new Promise((resolve) => setTimeout(resolve, 300))

    writeFileSync(path.join(repoFolder, 'screenwall/1_current/1_home/2_new.png'), pngHeader(1080, 2400))
    const heardChange = await readUntil(reader, 'event: changed', 3_000)
    controller.abort()

    expect(heardChange).toBe(true)
  })
})

describe('comments', () => {
  const pictureTarget = { page: 'current', group: 'home', picture: 'empty' }

  function apiAddress(rest: string): string {
    return `http://127.0.0.1:${running.port}/_screenwall/api/projects/${slug}/${rest}`
  }

  function sendJson(rest: string, body: unknown, method = 'POST', origin?: string): Promise<Response> {
    const headers = { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) }
    return fetch(apiAddress(rest), { method, headers, body: JSON.stringify(body) })
  }

  async function readProject(): Promise<ProjectData> {
    const response = await fetch(apiAddress('').slice(0, -1))
    return response.json()
  }

  async function startComment(text = 'Move the button lower.'): Promise<ShownComment> {
    const response = await sendJson('comments', { target: pictureTarget, spot: { across: 0.5, down: 1.5 }, text })
    const { id } = await response.json()
    const project = await readProject()
    return project.comments.find((comment) => comment.id === id) as ShownComment
  }

  it('keeps a comment on a picture, with a copy of the picture as it was, and shows it with the project', async () => {
    const comment = await startComment()

    const copy = await sendRawRequest(`/_screenwall/copies/${slug}/${comment.copyName}`)

    expect(comment).toMatchObject({ status: 'waiting-on-agent', isFound: true, target: pictureTarget })
    expect(comment.sizeThen).toEqual({ width: 1080, height: 2400 })
    expect(copy).toMatchObject({ status: 200, contentType: 'image/png' })
  })

  it('takes your replies, changes and done from the page', async () => {
    const comment = await startComment('First thought.')
    const firstMessageId = comment.messages[0].id

    await sendJson(`comments/${comment.id}/messages`, { text: 'Second thought.' })
    await sendJson(`comments/${comment.id}/messages/${firstMessageId}`, { text: 'First thought, changed.' }, 'PUT')
    await sendJson(`comments/${comment.id}/done`, { isDone: true }, 'PUT')
    const changed = (await readProject()).comments.find((candidate) => candidate.id === comment.id)

    expect(changed?.messages.map((message) => message.text)).toEqual(['First thought, changed.', 'Second thought.'])
    expect(changed?.status).toBe('done')
  })

  it('deletes a whole comment from the page, replies and all', async () => {
    const comment = await startComment('First thought.')
    await sendJson(`comments/${comment.id}/messages`, { text: 'Second thought.' })

    const response = await sendJson(`comments/${comment.id}`, {}, 'DELETE')
    const { comments } = await readProject()

    expect(response.ok).toBe(true)
    expect(comments.map((candidate) => candidate.id)).not.toContain(comment.id)
  })

  it('brings back a comment deleted a moment ago, replies and all, but only once', async () => {
    const comment = await startComment('First thought.')
    await sendJson(`comments/${comment.id}/messages`, { text: 'Second thought.' })
    await sendJson(`comments/${comment.id}`, {}, 'DELETE')

    const response = await sendJson(`comments/${comment.id}/restore`, {})
    const again = await sendJson(`comments/${comment.id}/restore`, {})
    const restored = (await readProject()).comments.find((candidate) => candidate.id === comment.id)

    expect(response.ok).toBe(true)
    expect(again.status).toBe(404)
    expect(restored?.messages.map((message) => message.text)).toEqual(['First thought.', 'Second thought.'])
  })

  it('refuses a comment on something that isn’t on the wall, or without a spot on a picture', async () => {
    const missing = await sendJson('comments', { target: { page: 'gone', group: null, picture: null }, text: 'Hi' })
    const withoutSpot = await sendJson('comments', { target: pictureTarget, text: 'Hi' })

    expect(missing.status).toBe(404)
    expect(withoutSpot.status).toBe(400)
  })

  it('refuses comments sent from another site’s page', async () => {
    const comment = { target: pictureTarget, spot: { across: 0, down: 0 }, text: 'Hi' }

    const response = await sendJson('comments', comment, 'POST', 'https://evil.example')

    expect(response.status).toBe(403)
  })

  it('hands out only copies named after their content, from the copies folder', async () => {
    const copiesFolder = path.join(repoFolder, '.screenwall/comments/pictures')
    await startComment()
    symlinkSync(path.join(outsideFolder, 'secret.png'), path.join(copiesFolder, '0123456789abcdef.png'))
    writeFileSync(path.join(copiesFolder, 'plain-name.png'), SECRET)

    const throughLink = await sendRawRequest(`/_screenwall/copies/${slug}/0123456789abcdef.png`)
    const plainName = await sendRawRequest(`/_screenwall/copies/${slug}/plain-name.png`)
    const climbing = await sendRawRequest(`/_screenwall/copies/${slug}/..%2f..%2f..%2flogo.png`)

    for (const response of [throughLink, plainName, climbing]) {
      expect(response.body).not.toContain(SECRET)
      expect(response.status).not.toBe(200)
    }
  })

  it('tells an open page when an agent answers a comment', async () => {
    const comment = await startComment()
    const controller = new AbortController()
    const events = await fetch(apiAddress('events'), { signal: controller.signal })
    const reader = (events.body as ReadableStream<Uint8Array>).getReader()
    await new Promise((resolve) => setTimeout(resolve, 300))

    await createCommentStore(repoFolder).answerAsAgent(commentToken(comment), 'Moved it lower.', true)
    const heardChange = await readUntil(reader, 'event: changed', 3_000)
    controller.abort()
    const answered = (await readProject()).comments.find((candidate) => candidate.id === comment.id)

    expect(heardChange).toBe(true)
    expect(answered?.status).toBe('ready-for-review')
  })

  it('remembers whether comments are off', async () => {
    await sendJson('comments-hidden', { hidden: true }, 'PUT')
    const hidden = (await readProject()).commentsHidden
    await sendJson('comments-hidden', { hidden: false }, 'PUT')

    expect(hidden).toBe(true)
    expect((await readProject()).commentsHidden).toBe(false)
  })

  it('remembers which pages are folded', async () => {
    await sendJson('folded-pages', { page: 'references', folded: true }, 'PUT')
    await sendJson('folded-pages', { page: 'ideas', folded: true }, 'PUT')
    await sendJson('folded-pages', { page: 'references', folded: false }, 'PUT')
    const withoutPage = await sendJson('folded-pages', { folded: true }, 'PUT')

    expect((await readProject()).foldedPages).toEqual(['ideas'])
    expect(withoutPage.status).toBe(400)
  })
})

describe('stopping once no tab is open', () => {
  const TAB_ID = 'k3x9m2p7q1w8'

  function sendTabRequest(port: number, method: string, tabId?: string, origin?: string): Promise<Response> {
    const tabPart = tabId === undefined ? '' : `/${encodeURIComponent(tabId)}`
    const headers: Record<string, string> = origin ? { Origin: origin } : {}
    return fetch(`http://127.0.0.1:${port}/_screenwall/api/tabs${tabPart}`, { method, headers })
  }

  it('takes check-ins and goodbyes from its own page, and refuses them from another site’s page', async () => {
    const ownPage = `http://localhost:${running.port}`
    const checkIn = await sendTabRequest(running.port, 'PUT', TAB_ID, ownPage)
    const goodbye = await sendTabRequest(running.port, 'DELETE', TAB_ID, ownPage)
    const tabOnItsWay = await sendTabRequest(running.port, 'POST')
    const fromAnotherSite = await sendTabRequest(running.port, 'PUT', TAB_ID, 'https://evil.example')
    const madeUpId = await sendTabRequest(running.port, 'PUT', 'Not a tab', ownPage)

    expect([checkIn.status, goodbye.status, tabOnItsWay.status]).toEqual([204, 204, 204])
    expect(fromAnotherSite.status).toBe(403)
    expect(madeUpId.status).toBe(400)
  })

  it('stops a few moments after its last tab closes, when it was started to', async () => {
    let markStopped = () => {}
    const stopped = new Promise<void>((resolve) => (markStopped = resolve))
    const tabWaits = { afterLastTabClosedMs: 100, quietTabMs: 10_000, firstTabMs: 10_000 }
    const options = {
      settingsFile: path.join(workFolder, 'settings-for-stopping.json'),
      pageFolder: path.join(workFolder, 'page'),
      guideFile: path.join(workFolder, 'guide.md'),
      onNoTabOpen: () => markStopped(),
      tabWaits,
    }
    const stopping = await startScreenwallServer(options, 0)

    try {
      await sendTabRequest(stopping.port, 'PUT', TAB_ID)
      const closedAt = Date.now()
      await sendTabRequest(stopping.port, 'DELETE', TAB_ID)
      await stopped

      expect(Date.now() - closedAt).toBeGreaterThanOrEqual(90)
    } finally {
      stopping.close()
    }
  })

  it('leaves nothing waiting for tabs when its port is taken, which would stop the Screenwall that did start', async () => {
    let noTabOpenCalls = 0
    const tabWaits = { afterLastTabClosedMs: 20, quietTabMs: 20, firstTabMs: 20 }
    const pageFolder = path.join(workFolder, 'page')
    const options = { ...optionsWithPageIn(pageFolder), onNoTabOpen: () => noTabOpenCalls++, tabWaits }

    const startOnTakenPort = startScreenwallServer(options, running.port)

    await expect(startOnTakenPort).rejects.toMatchObject({ code: 'EADDRINUSE' })
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(noTabOpenCalls).toBe(0)
  })
})

describe('making way for a Screenwall on newer code', () => {
  function askToStop(port: number, origin?: string): Promise<Response> {
    const headers: Record<string, string> = origin ? { Origin: origin } : {}
    return fetch(`http://127.0.0.1:${port}/_screenwall/api/stop`, { method: 'POST', headers })
  }

  it('stops once it has answered, when it was started to, and only for programs on this computer', async () => {
    let stopAskedCount = 0
    let markStopAsked = () => {}
    const stopAsked = new Promise<void>((resolve) => (markStopAsked = resolve))
    const onStopAsked = () => {
      stopAskedCount++
      markStopAsked()
    }
    const options = { ...optionsWithPageIn(path.join(workFolder, 'page')), onStopAsked }
    const willing = await startScreenwallServer(options, 0)

    try {
      const fromAnotherSite = await askToStop(willing.port, 'https://evil.example')
      const fromAProgram = await askToStop(willing.port)
      await stopAsked

      expect(fromAnotherSite.status).toBe(403)
      expect(fromAProgram.status).toBe(204)
      expect(stopAskedCount).toBe(1)
    } finally {
      willing.close()
    }
  })

  it('refuses when it wasn’t started to, as in development', async () => {
    const response = await askToStop(running.port)

    expect(response.status).toBe(404)
  })
})

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, text: string, timeoutMs: number): Promise<boolean> {
  const decoder = new TextDecoder()
  const deadline = Date.now() + timeoutMs
  let received = ''
  while (Date.now() < deadline) {
    const timeLeft = deadline - Date.now()
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeLeft))
    const chunk = await Promise.race([reader.read(), timeout])
    if (chunk === null || chunk.done) return received.includes(text)
    received += decoder.decode(chunk.value)
    if (received.includes(text)) return true
  }
  return false
}
