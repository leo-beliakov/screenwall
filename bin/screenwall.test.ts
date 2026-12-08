import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { makeTempFolder, removeTempFolder } from '../src/server/testFolders.ts'

const COMMAND = path.join(import.meta.dirname, 'screenwall.ts')
const isPageBuilt = existsSync(path.join(import.meta.dirname, '..', 'dist', 'index.html'))
const firstPort = 47_000 + Math.floor(Math.random() * 1_000) * 2

const workFolder = makeTempFolder({ 'android/screenwall/1_current/1_home/1_a.png': '', 'ios/': '' })
const settingsFile = path.join(workFolder, 'settings.json')
const runningCommands: ChildProcess[] = []
const otherServers: http.Server[] = []

afterAll(() => {
  runningCommands.forEach((command) => command.kill('SIGINT'))
  otherServers.forEach((server) => server.close())
  removeTempFolder(workFolder)
})

// Runs `screenwall` and resolves once its output has the text, its first line by default, or with everything it printed
// once it exits.
function runScreenwall(
  commandArguments: string[],
  port: number,
  untilOutputHas = '\n',
): Promise<{ output: string; command: ChildProcess }> {
  const command = spawn(process.execPath, [COMMAND, ...commandArguments], {
    env: { ...process.env, SCREENWALL_SETTINGS_FILE: settingsFile, SCREENWALL_PORT: String(port) },
  })
  runningCommands.push(command)
  return new Promise((resolve, reject) => {
    let output = ''
    command.stdout.on('data', (chunk) => {
      output += chunk
      if (output.includes(untilOutputHas)) resolve({ output, command })
    })
    command.stderr.on('data', (chunk) => (output += chunk))
    command.on('exit', () => resolve({ output, command }))
    command.on('error', reject)
  })
}

describe.skipIf(!isPageBuilt)('the screenwall command', () => {
  it('starts Screenwall, then opens projects in the running one instead of starting another', async () => {
    const first = await runScreenwall(['--no-open', path.join(workFolder, 'android')], firstPort)
    const second = await runScreenwall(['--no-open', path.join(workFolder, 'ios')], firstPort)

    expect(first.output).toContain(`Screenwall is running at http://localhost:${firstPort}/android`)
    expect(second.output).toContain(`Screenwall is already running at http://localhost:${firstPort}/ios`)
    expect(await exitCodeOf(second.command)).toBe(0)
    expect(first.command.exitCode).toBeNull()
  })

  it('takes the next free port when something else has the first one', async () => {
    const takenPort = firstPort + 1
    const otherServer = http.createServer((_request, response) => response.end('not screenwall'))
    otherServers.push(otherServer)
    await new Promise<void>((resolve) => otherServer.listen(takenPort, '127.0.0.1', resolve))

    const started = await runScreenwall(['--no-open'], takenPort)

    expect(started.output).toContain(`Screenwall is running at http://localhost:${takenPort + 1}/`)
  })

  it('says so when the folder doesn’t exist', async () => {
    const result = await runScreenwall(['--no-open', path.join(workFolder, 'missing')], firstPort)

    expect(result.output).toContain('There\'s no folder at')
    expect(await exitCodeOf(result.command)).toBe(1)
  })

  it('replaces a Screenwall running older code on its port, so its tabs reload into the new one', async () => {
    const port = firstPort + 4
    await startOlderScreenwall(port, { knowsVersions: true })

    const started = await runScreenwall(['--no-open'], port, 'Ctrl+C')
    const hello = await (await fetch(`http://127.0.0.1:${port}/_screenwall/api/hello`)).json()

    expect(started.output).toContain(`Screenwall is running at http://localhost:${port}/`)
    expect(started.output).toContain('It replaced a Screenwall running older code')
    expect(hello.version).toMatch(/^[0-9a-f]{12}$/)
  })

  it('leaves a Screenwall from before versions running, takes the next port and says so', async () => {
    const port = firstPort + 6
    await startOlderScreenwall(port, { knowsVersions: false })

    const started = await runScreenwall(['--no-open'], port, 'once its tabs are closed')

    expect(started.output).toContain(`Screenwall is running at http://localhost:${port + 1}/`)
    expect(started.output).toContain(`The Screenwall at http://localhost:${port} runs older code`)
  })
})

// A Screenwall running older code, which makes way when asked. One from before versions names none and doesn't know
// how to make way.
async function startOlderScreenwall(port: number, { knowsVersions }: { knowsVersions: boolean }): Promise<void> {
  const olderScreenwall = http.createServer((request, response) => {
    const route = `${request.method} ${request.url}`
    if (route === 'GET /_screenwall/api/hello') {
      const hello = knowsVersions ? { app: 'screenwall', version: 'older' } : { app: 'screenwall' }
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(hello))
    } else if (route === 'POST /_screenwall/api/stop' && knowsVersions) {
      response.writeHead(204).end(() => {
        olderScreenwall.close()
        olderScreenwall.closeAllConnections()
      })
    } else {
      response.writeHead(404).end()
    }
  })
  otherServers.push(olderScreenwall)
  await new Promise<void>((resolve) => olderScreenwall.listen(port, '127.0.0.1', resolve))
}

describe('screenwall comments', () => {
  it('lists comments in the folder it runs in, without starting Screenwall', async () => {
    const command = spawn(process.execPath, [COMMAND, 'comments'], { cwd: path.join(workFolder, 'android') })
    runningCommands.push(command)
    let output = ''
    command.stdout.on('data', (chunk) => (output += chunk))

    expect(await exitCodeOf(command)).toBe(0)
    expect(output).toContain('No comments wait on you.')
  })
})

function exitCodeOf(command: ChildProcess): Promise<number | null> {
  if (command.exitCode !== null) return Promise.resolve(command.exitCode)
  return new Promise((resolve) => command.on('exit', resolve))
}
