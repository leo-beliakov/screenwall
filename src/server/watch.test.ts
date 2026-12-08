import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { TestContext } from 'vitest'
import { makeTempFolder, pngHeader, removeTempFolder } from './testFolders.ts'
import type { FolderTree } from './testFolders.ts'
import { watchCommentsFolder, watchProjectFolder } from './watch.ts'
import type { FolderWatcher } from './watch.ts'

// The watchers use real folders and real timers: changes settle after 300 ms, and a missing folder is looked for
// every 2 seconds. Each test has its own folder and cleans up after itself, so they run side by side.

const STARTUP_MS = 200
const QUIET_MS = 900

describe.concurrent('watchProjectFolder', () => {
  it('calls back once when a burst of picture changes settles', async ({ onTestFinished }) => {
    const folder = await tempFolder(onTestFinished, { 'screenwall/1_current/1_home/1_empty.png': pngHeader(10, 20) })
    const onChange = vi.fn()
    await startWatching(onTestFinished, watchProjectFolder(folder, onChange))

    writeFileSync(path.join(folder, 'screenwall/1_current/1_home/2_full.png'), pngHeader(10, 20))
    writeFileSync(path.join(folder, 'screenwall/1_current/1_home/3_error.png'), pngHeader(10, 20))
    writeFileSync(path.join(folder, 'screenwall/1_current/1_home/note.md'), 'A note.')

    await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 3_000 })
    await wait(QUIET_MS)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('leaves out hidden files and changes below the fourth level', async ({ onTestFinished }) => {
    const tree = { 'screenwall/1_current/1_home/1_empty.png': pngHeader(10, 20), 'screenwall/a/b/c/d/': '' }
    const folder = await tempFolder(onTestFinished, tree)
    const onChange = vi.fn()
    await startWatching(onTestFinished, watchProjectFolder(folder, onChange))

    writeFileSync(path.join(folder, 'screenwall/1_current/.DS_Store'), 'hidden')
    writeFileSync(path.join(folder, 'screenwall/a/b/c/d/too_deep.png'), pngHeader(10, 20))

    await wait(QUIET_MS)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('follows a screenwall folder that appears in the opened folder', async ({ onTestFinished }) => {
    const folder = await tempFolder(onTestFinished, { 'README.md': 'An app.' })
    const onChange = vi.fn()
    await startWatching(onTestFinished, watchProjectFolder(folder, onChange))

    mkdirSync(path.join(folder, 'screenwall'))
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1), { timeout: 3_000 })
    await wait(STARTUP_MS)
    writeFileSync(path.join(folder, 'screenwall/1_home.png'), pngHeader(10, 20))

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2), { timeout: 3_000 })
  })
})

describe.concurrent('watchCommentsFolder', () => {
  it('calls back when a comment file changes', async ({ onTestFinished }) => {
    const folder = await tempFolder(onTestFinished, { '.screenwall/comments/': '' })
    const commentsFolder = path.join(folder, '.screenwall/comments')
    const onChange = vi.fn()
    await startWatching(onTestFinished, watchCommentsFolder(commentsFolder, onChange))

    writeFileSync(path.join(commentsFolder, 'k3x9m2.json'), '{}')

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1), { timeout: 3_000 })
  })

  it('calls back once the comments folder appears, and watches it from then on', async ({ onTestFinished }) => {
    const folder = await tempFolder(onTestFinished)
    const commentsFolder = path.join(folder, '.screenwall/comments')
    const onChange = vi.fn()
    await startWatching(onTestFinished, watchCommentsFolder(commentsFolder, onChange))

    mkdirSync(commentsFolder, { recursive: true })
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1), { timeout: 4_000 })
    await wait(STARTUP_MS)
    writeFileSync(path.join(commentsFolder, 'k3x9m2.json'), '{}')

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2), { timeout: 3_000 })
  })
})

type OnTestFinished = TestContext['onTestFinished']

// Made a moment before the watching starts, so the watcher doesn't hear the folder being made.
async function tempFolder(onTestFinished: OnTestFinished, tree: FolderTree = {}): Promise<string> {
  const folder = makeTempFolder(tree)
  onTestFinished(() => removeTempFolder(folder))
  await wait(STARTUP_MS)
  return folder
}

// The system takes a moment to start reporting changes to a new watcher.
async function startWatching(onTestFinished: OnTestFinished, watcher: FolderWatcher): Promise<void> {
  onTestFinished(() => watcher.close())
  await wait(STARTUP_MS)
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
