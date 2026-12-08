import { statSync, watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import path from 'node:path'
import { PICTURES_FOLDER_NAME } from './projects.ts'

// Watches a project's pictures folder and its comments folder, and calls back once changes settle. In the pictures
// folder only the top four levels matter: pages, sub-pages, groups, and the pictures and notes in them.

/** Stops watching when closed. */
export type FolderWatcher = { close(): void }

/** A folder to watch, and which of the names it reports changes to count. */
type Watch = { folder: string; recursive: boolean; counts(fileName: string | null): boolean }

/** The folder whose changes matter, as things are on disk now, and the watches that see them. */
type WatchPlan = { folder: string; watches: Watch[] }

const SETTLE_DELAY_MS = 300
const WATCHED_LEVELS = 4
const MISSING_FOLDER_CHECK_MS = 2_000

/** Calls onChange about 300 ms after the last change, also when a `screenwall` folder appears or goes away. */
export function watchProjectFolder(openedFolder: string, onChange: () => void): FolderWatcher {
  return watchUntilClosed(() => planPicturesFolderWatches(openedFolder), onChange)
}

/** Calls onChange about 300 ms after a comment file changes, also when the comments folder appears or goes away. */
export function watchCommentsFolder(commentsFolder: string, onChange: () => void): FolderWatcher {
  const watches = [{ folder: commentsFolder, recursive: false, counts: () => true }]
  return watchUntilClosed(() => ({ folder: commentsFolder, watches }), onChange)
}

// While the opened folder has a `screenwall` folder, that's the pictures folder, and the opened folder is watched too,
// for it coming or going.
function planPicturesFolderWatches(openedFolder: string): WatchPlan {
  const picturesFolder = findPicturesFolderNow(openedFolder)
  const isPicturesFolderInside = picturesFolder !== openedFolder
  const comingOrGoing = { folder: openedFolder, recursive: false, counts: isPicturesFolderName }
  const topLevels = { folder: picturesFolder, recursive: true, counts: isWithinWatchedLevels }
  return { folder: picturesFolder, watches: isPicturesFolderInside ? [comingOrGoing, topLevels] : [topLevels] }
}

// Starts over on the folder planned now whenever the watched one moves or is replaced. While the folder is missing,
// there's nothing to watch, so it looks again every couple of seconds.
function watchUntilClosed(planWatches: () => WatchPlan, onChange: () => void): FolderWatcher {
  let watchers: FSWatcher[] = []
  let watchedFolderIdentity: string | null = null
  let settleTimer: NodeJS.Timeout | undefined
  let retryTimer: NodeJS.Timeout | undefined

  startWatching()

  return {
    close() {
      clearTimeout(settleTimer)
      clearTimeout(retryTimer)
      stopWatching()
    },
  }

  function startWatching(): void {
    stopWatching()
    const plan = planWatches()
    watchedFolderIdentity = folderIdentity(plan.folder)
    if (watchedFolderIdentity === null) return checkAgainLater()
    try {
      for (const plannedWatch of plan.watches) watchers.push(startWatch(plannedWatch))
    } catch {
      stopWatching()
      checkAgainLater()
    }
  }

  function startWatch({ folder, recursive, counts }: Watch): FSWatcher {
    const watcher = watch(folder, { recursive }, (_event, fileName) => {
      if (counts(fileName)) changeHappened()
    })
    watcher.on('error', changeHappened)
    return watcher
  }

  function changeHappened(): void {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(changesSettled, SETTLE_DELAY_MS)
  }

  function changesSettled(): void {
    const folderMovedOrReplaced = folderIdentity(planWatches().folder) !== watchedFolderIdentity
    if (folderMovedOrReplaced) startWatching()
    onChange()
  }

  function checkAgainLater(): void {
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => {
      startWatching()
      const folderIsThere = watchedFolderIdentity !== null
      if (folderIsThere) onChange()
    }, MISSING_FOLDER_CHECK_MS)
  }

  function stopWatching(): void {
    watchers.forEach((watcher) => watcher.close())
    watchers = []
  }
}

// The opened folder's own watcher names what changed right inside it, or nothing when it can't tell.
function isPicturesFolderName(fileName: string | null): boolean {
  return fileName === null || fileName === PICTURES_FOLDER_NAME
}

function isWithinWatchedLevels(fileName: string | null): boolean {
  if (fileName === null) return true
  const parts = fileName.split(/[\\/]/).filter(Boolean)
  const isHidden = parts.some((part) => part.startsWith('.'))
  return parts.length <= WATCHED_LEVELS && !isHidden
}

function findPicturesFolderNow(openedFolder: string): string {
  const innerFolder = path.join(openedFolder, PICTURES_FOLDER_NAME)
  return statSync(innerFolder, { throwIfNoEntry: false })?.isDirectory() ? innerFolder : openedFolder
}

function folderIdentity(folder: string): string | null {
  const stats = statSync(folder, { throwIfNoEntry: false })
  return stats?.isDirectory() ? `${folder}:${stats.dev}:${stats.ino}` : null
}
