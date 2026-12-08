#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { readBuiltPage, screenwallVersion } from '../src/server/codeVersion.ts'
import { runCommentsCommand } from '../src/server/commentsCommand.ts'
import { defaultScreenwallOptions, LOOPBACK_ADDRESS, startScreenwallServer } from '../src/server/server.ts'
import type { RunningScreenwall, ScreenwallOptions } from '../src/server/server.ts'

// The `screenwall` command: starts Screenwall, or opens the project in the one that's already running. One running
// other code, from before Screenwall was updated, is replaced, and its tabs reload into the new one. A Screenwall it
// starts stops by itself once no tab has it open. `screenwall comments` is how agents read and answer the comments
// left in Screenwall.

type CommandOptions = { folder: string | null; openBrowser: boolean; showHelp: boolean }
type FoundScreenwall = {
  port: number
  ours: RunningScreenwall | null
  replacedOlder: boolean
  olderLeftAt: number | null
}

const FIRST_PORT = Number(process.env.SCREENWALL_PORT ?? 4100)
const PORTS_TO_TRY = 100
const HELLO_TIMEOUT_MS = 1_500
const PORT_FREEING_WAIT_MS = 3_000
const PORT_RETRY_MS = 100
const KNOWN_FLAGS = new Set(['--no-open', '--help', '-h'])
const SCREENWALL_FOLDER = path.join(import.meta.dirname, '..')
const USAGE = `Shows an app's screens side by side in your browser.

  screenwall              open the start screen
  screenwall <folder>     open a project; "screenwall ." opens the folder you're in
  --no-open               don't open a browser tab, just print the address
  screenwall comments     list the comments waiting on an agent; "screenwall comments --help" says more

It stops by itself once no tab has it open, or with Ctrl+C.
The folder rules are in ${path.join(SCREENWALL_FOLDER, 'docs', 'guide.md')}.`

await main()

async function main(): Promise<void> {
  const commandArguments = process.argv.slice(2)
  if (commandArguments[0] === 'comments') return runCommentsCommandInThisFolder(commandArguments.slice(1))
  const options = parseCommandLine(commandArguments)
  if (options.showHelp) return console.log(USAGE)
  const folder = options.folder === null ? null : resolveFolderOrExit(options.folder)

  const screenwall = await findOrStartScreenwall()
  const address = await openFolderInScreenwall(screenwall, folder)
  if (screenwall.ours) {
    console.log(`Screenwall is running at ${address}`)
    if (screenwall.replacedOlder) console.log('It replaced a Screenwall running older code, whose tabs reload into it.')
    console.log('It stops by itself a few seconds after its last tab closes, or in 2 minutes if no tab opens it.')
    console.log('Ctrl+C stops it now.')
    stopOnCtrlC(screenwall.ours)
  } else {
    await tellRunningScreenwallATabIsOnItsWay(screenwall.port)
    console.log(`Screenwall is already running at ${address}`)
  }
  if (screenwall.olderLeftAt !== null) tellOlderScreenwallIsLeftRunning(screenwall.olderLeftAt)
  if (options.openBrowser) openInBrowser(address)
}

async function runCommentsCommandInThisFolder(commentsArguments: string[]): Promise<void> {
  process.exitCode = await runCommentsCommand(commentsArguments, {
    workingFolder: process.cwd(),
    print: (text) => console.log(text),
    printError: (text) => console.error(text),
  })
}

function parseCommandLine(commandArguments: string[]): CommandOptions {
  const folders = commandArguments.filter((argument) => !argument.startsWith('-'))
  const flags = commandArguments.filter((argument) => argument.startsWith('-'))
  const hasUnknownFlag = flags.some((flag) => !KNOWN_FLAGS.has(flag))
  if (hasUnknownFlag || folders.length > 1) exitWithMessage(USAGE)
  return {
    folder: folders[0] ?? null,
    openBrowser: !flags.includes('--no-open'),
    showHelp: flags.includes('--help') || flags.includes('-h'),
  }
}

function resolveFolderOrExit(folder: string): string {
  const fullPath = path.resolve(folder)
  const isFolder = statSync(fullPath, { throwIfNoEntry: false })?.isDirectory() ?? false
  if (!isFolder) exitWithMessage(`There's no folder at ${fullPath}.`)
  return fullPath
}

// Port 4100 unless something else has it, then the next free one. A Screenwall already there that runs this code is
// reused. One running other code is asked to make way, and replaced on its port; one too old to be asked is left
// running, and this one takes the next free port.
async function findOrStartScreenwall(): Promise<FoundScreenwall> {
  const ownVersion = versionOfInstalledScreenwall()
  let olderLeftAt: number | null = null
  for (let port = FIRST_PORT; port < FIRST_PORT + PORTS_TO_TRY; port++) {
    const running = await helloFromScreenwallAt(port)
    // While this Screenwall's page isn't built, as during a build, any running Screenwall beats none.
    const isReusable = running !== null && (ownVersion === null || running.version === ownVersion)
    if (isReusable) return { port, ours: null, replacedOlder: false, olderLeftAt }
    if (ownVersion === null) exitAsPageIsNotBuilt()
    const runsOtherCode = running !== null
    const madeWay = runsOtherCode && (await askScreenwallToMakeWay(port))
    if (runsOtherCode && !madeWay) {
      olderLeftAt ??= port
      continue
    }
    const started = await startScreenwallAt(port, { isPortBeingFreed: madeWay })
    if (started) return { port, ours: started, replacedOlder: madeWay, olderLeftAt }
    const justStarted = await helloFromScreenwallAt(port)
    const anotherCommandJustStartedOne = justStarted?.version === ownVersion
    if (anotherCommandJustStartedOne) return { port, ours: null, replacedOlder: false, olderLeftAt }
  }
  return exitWithMessage(`Ports ${FIRST_PORT} to ${FIRST_PORT + PORTS_TO_TRY - 1} are all taken.`)
}

// Null while its page isn't built, or a build is still writing it.
function versionOfInstalledScreenwall(): string | null {
  const page = readBuiltPage(defaultScreenwallOptions().pageFolder)
  return page && screenwallVersion(page)
}

// What a Screenwall on the port says about itself: null when the port is free or something else has it. A Screenwall
// from before versions doesn't name one.
async function helloFromScreenwallAt(port: number): Promise<{ version: string | null } | null> {
  try {
    const response = await fetch(`http://${LOOPBACK_ADDRESS}:${port}/_screenwall/api/hello`, {
      signal: AbortSignal.timeout(HELLO_TIMEOUT_MS),
    })
    const hello = await response.json()
    if (hello?.app !== 'screenwall') return null
    return { version: typeof hello.version === 'string' ? hello.version : null }
  } catch {
    return null
  }
}

// Only a Screenwall started by the command agrees. One from before versions answers "not found".
async function askScreenwallToMakeWay(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://${LOOPBACK_ADDRESS}:${port}/_screenwall/api/stop`, {
      method: 'POST',
      signal: AbortSignal.timeout(HELLO_TIMEOUT_MS),
    })
    return response.status === 204
  } catch {
    return false
  }
}

// A port that a Screenwall making way still holds comes free a moment later, once it has stopped.
async function startScreenwallAt(
  port: number,
  { isPortBeingFreed }: { isPortBeingFreed: boolean },
): Promise<RunningScreenwall | null> {
  const giveUpAt = Date.now() + (isPortBeingFreed ? PORT_FREEING_WAIT_MS : 0)
  for (;;) {
    const started = await startScreenwallServer(optionsForScreenwallItStarts(), port).catch(ignorePortInUse)
    const isTimeToGiveUp = Date.now() >= giveUpAt
    if (started || isTimeToGiveUp) return started
    await delay(PORT_RETRY_MS)
  }
}

// So it never runs forgotten, on old code, for days, and a Screenwall on newer code can take its place.
function optionsForScreenwallItStarts(): ScreenwallOptions {
  return { ...defaultScreenwallOptions(), onNoTabOpen: stopAsNoTabIsOpen, onStopAsked: stopToMakeWay }
}

function stopAsNoTabIsOpen(): never {
  console.log('Screenwall stopped, since no tab had it open. Run screenwall again to start it.')
  process.exit(0)
}

function stopToMakeWay(): never {
  console.log('Screenwall stopped to make way for one running newer code.')
  process.exit(0)
}

function tellOlderScreenwallIsLeftRunning(port: number): void {
  console.log(`The Screenwall at http://localhost:${port} runs older code and couldn't be replaced.`)
  console.log('It stops by itself once its tabs are closed.')
}

// Its last tab may have just closed, so it's told to wait for the one the command opens now, or an agent opens soon.
// An older Screenwall that doesn't know about tabs answers "not found", which is fine.
async function tellRunningScreenwallATabIsOnItsWay(port: number): Promise<void> {
  await fetch(`http://${LOOPBACK_ADDRESS}:${port}/_screenwall/api/tabs`, { method: 'POST' }).catch(() => {})
}

function exitAsPageIsNotBuilt(): never {
  return exitWithMessage(`Screenwall's page isn't built yet. Run "npm run build" in ${SCREENWALL_FOLDER}.`)
}

function ignorePortInUse(error: NodeJS.ErrnoException): null {
  if (error.code === 'EADDRINUSE') return null
  throw error
}

async function openFolderInScreenwall(screenwall: FoundScreenwall, folder: string | null): Promise<string> {
  const startScreenAddress = `http://localhost:${screenwall.port}/`
  if (folder === null) return startScreenAddress
  const slug = screenwall.ours
    ? (await screenwall.ours.screenwall.openFolder(folder)).slug
    : await askRunningScreenwallToOpen(screenwall.port, folder)
  return startScreenAddress + encodeURIComponent(slug)
}

async function askRunningScreenwallToOpen(port: number, folder: string): Promise<string> {
  const response = await fetch(`http://${LOOPBACK_ADDRESS}:${port}/_screenwall/api/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder }),
  })
  const answer = await response.json()
  if (!response.ok) exitWithMessage(answer.error ?? 'The running Screenwall couldn’t open that folder.')
  return answer.slug
}

function openInBrowser(address: string): void {
  const opener = spawn(...browserOpenerCommand(address), { stdio: 'ignore', detached: true })
  opener.on('error', () => console.log(`Open ${address} in your browser.`))
  opener.unref()
}

function browserOpenerCommand(address: string): [string, string[]] {
  if (process.platform === 'darwin') return ['open', [address]]
  if (process.platform === 'win32') return ['cmd', ['/c', 'start', '""', address]]
  return ['xdg-open', [address]]
}

function stopOnCtrlC(running: RunningScreenwall): void {
  const stop = () => {
    running.close()
    console.log('\nScreenwall stopped.')
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

function exitWithMessage(message: string): never {
  console.error(message)
  process.exit(1)
}
