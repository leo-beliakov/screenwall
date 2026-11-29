import { symlinkSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { OutgoingHttpHeaders } from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startScreenwallServer } from './server.ts'
import type { RunningScreenwall } from './server.ts'
import { makeTempFolder, pngHeader, removeTempFolder } from './testFolders.ts'

const SECRET = 'TOP SECRET CONTENT'

let running: RunningScreenwall
let workFolder: string
let repoFolder: string
let outsideFolder: string
let slug: string

beforeAll(async () => {
  workFolder = makeTempFolder({ 'page/index.html': '<!doctype html><title>Screenwall</title>' })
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
