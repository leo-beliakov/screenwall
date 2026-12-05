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

// Runs `screenwall` and resolves with its first line of output, or everything it printed once it exits.
function runScreenwall(commandArguments: string[], port: number): Promise<{ output: string; command: ChildProcess }> {
  const command = spawn(process.execPath, [COMMAND, ...commandArguments], {
    env: { ...process.env, SCREENWALL_SETTINGS_FILE: settingsFile, SCREENWALL_PORT: String(port) },
  })
  runningCommands.push(command)
  return new Promise((resolve, reject) => {
    let output = ''
    command.stdout.on('data', (chunk) => {
      output += chunk
      if (output.includes('\n')) resolve({ output, command })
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
})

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
