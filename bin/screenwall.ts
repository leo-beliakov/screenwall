#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { runCommentsCommand } from '../src/server/commentsCommand.ts'
import { defaultScreenwallOptions, LOOPBACK_ADDRESS, startScreenwallServer } from '../src/server/server.ts'
import type { RunningScreenwall, ScreenwallOptions } from '../src/server/server.ts'

// The `screenwall` command: starts Screenwall, or opens the project in the one that's already running. A Screenwall
// it starts stops by itself once no tab has it open. `screenwall comments` is how agents read and answer the comments
// left in Screenwall.

type CommandOptions = { folder: string | null; openBrowser: boolean; showHelp: boolean }
type FoundScreenwall = { port: number; ours: RunningScreenwall | null }

const FIRST_PORT = Number(process.env.SCREENWALL_PORT ?? 4100)
const PORTS_TO_TRY = 100
const HELLO_TIMEOUT_MS = 1_500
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
    console.log('It stops by itself a few seconds after its last tab closes, or in 2 minutes if no tab opens it.')
    console.log('Ctrl+C stops it now.')
    stopOnCtrlC(screenwall.ours)
  } else {
    await tellRunningScreenwallATabIsOnItsWay(screenwall.port)
    console.log(`Screenwall is already running at ${address}`)
  }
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

// Port 4100 unless something else has it, then the next free one. A Screenwall already on one of them is reused.
async function findOrStartScreenwall(): Promise<FoundScreenwall> {
  for (let port = FIRST_PORT; port < FIRST_PORT + PORTS_TO_TRY; port++) {
    if (await isScreenwallRunningAt(port)) return { port, ours: null }
    exitIfPageIsNotBuilt()
    const started = await startScreenwallServer(optionsThatStopWithTheLastTab(), port).catch(ignorePortInUse)
    if (started) return { port, ours: started }
    const anotherScreenwallJustStarted = await isScreenwallRunningAt(port)
    if (anotherScreenwallJustStarted) return { port, ours: null }
  }
  return exitWithMessage(`Ports ${FIRST_PORT} to ${FIRST_PORT + PORTS_TO_TRY - 1} are all taken.`)
}

async function isScreenwallRunningAt(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://${LOOPBACK_ADDRESS}:${port}/_screenwall/api/hello`, {
      signal: AbortSignal.timeout(HELLO_TIMEOUT_MS),
    })
    const hello = await response.json()
    return hello?.app === 'screenwall'
  } catch {
    return false
  }
}

// So it never runs forgotten, on old code, for days.
function optionsThatStopWithTheLastTab(): ScreenwallOptions {
  return { ...defaultScreenwallOptions(), onNoTabOpen: stopAsNoTabIsOpen }
}

function stopAsNoTabIsOpen(): never {
  console.log('Screenwall stopped, since no tab had it open. Run screenwall again to start it.')
  process.exit(0)
}

// Its last tab may have just closed, so it's told to wait for the one the command opens now, or an agent opens soon.
// An older Screenwall that doesn't know about tabs answers "not found", which is fine.
async function tellRunningScreenwallATabIsOnItsWay(port: number): Promise<void> {
  await fetch(`http://${LOOPBACK_ADDRESS}:${port}/_screenwall/api/tabs`, { method: 'POST' }).catch(() => {})
}

function exitIfPageIsNotBuilt(): void {
  const pageFolder = defaultScreenwallOptions().pageFolder
  const isPageBuilt = pageFolder !== null && existsSync(path.join(pageFolder, 'index.html'))
  if (!isPageBuilt) exitWithMessage(`Screenwall's page isn't built yet. Run "npm run build" in ${SCREENWALL_FOLDER}.`)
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
