import { statSync, watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import path from 'node:path'
import { PICTURES_FOLDER_NAME } from './projects.ts'

// Watches a project's pictures folder and calls back once changes settle. Only the top four levels matter: pages,
// sub-pages, groups, and the pictures and notes in them.

/** Stops watching when closed. */
export type FolderWatcher = { close(): void }

const SETTLE_DELAY_MS = 300
const WATCHED_LEVELS = 4
const MISSING_FOLDER_CHECK_MS = 2_000

/** Calls onChange about 300 ms after the last change, also when a `screenwall` folder appears or goes away. */
export function watchProjectFolder(openedFolder: string, onChange: () => void): FolderWatcher {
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
    const picturesFolder = findPicturesFolderNow(openedFolder)
    watchedFolderIdentity = folderIdentity(picturesFolder)
    if (watchedFolderIdentity === null) return checkAgainLater()
    try {
      if (picturesFolder !== openedFolder) watchers.push(watchForPicturesFolderComingOrGoing())
      watchers.push(watchTopLevels(picturesFolder))
    } catch {
      stopWatching()
      checkAgainLater()
    }
  }

  function watchTopLevels(picturesFolder: string): FSWatcher {
    const watcher = watch(picturesFolder, { recursive: true }, (_event, fileName) => {
      if (isWithinWatchedLevels(fileName)) changeHappened()
    })
    watcher.on('error', changeHappened)
    return watcher
  }

  function watchForPicturesFolderComingOrGoing(): FSWatcher {
    const watcher = watch(openedFolder, (_event, fileName) => {
      if (fileName === null || fileName === PICTURES_FOLDER_NAME) changeHappened()
    })
    watcher.on('error', changeHappened)
    return watcher
  }

  function changeHappened(): void {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(changesSettled, SETTLE_DELAY_MS)
  }

  function changesSettled(): void {
    const picturesFolderNow = findPicturesFolderNow(openedFolder)
    const picturesFolderMovedOrReplaced = folderIdentity(picturesFolderNow) !== watchedFolderIdentity
    if (picturesFolderMovedOrReplaced) startWatching()
    onChange()
  }

  // The folder is missing, so there's nothing to watch: look again every couple of seconds.
  function checkAgainLater(): void {
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => {
      startWatching()
      const folderIsBack = watchedFolderIdentity !== null
      if (folderIsBack) onChange()
    }, MISSING_FOLDER_CHECK_MS)
  }

  function stopWatching(): void {
    watchers.forEach((watcher) => watcher.close())
    watchers = []
  }
}

/** Calls onChange about 300 ms after a comment file changes, also when the comments folder appears or goes away. */
export function watchCommentsFolder(commentsFolder: string, onChange: () => void): FolderWatcher {
  let watcher: FSWatcher | null = null
  let watchedFolderIdentity: string | null = null
  let settleTimer: NodeJS.Timeout | undefined
  let retryTimer: NodeJS.Timeout | undefined

  startWatching()

  return {
    close() {
      clearTimeout(settleTimer)
      clearTimeout(retryTimer)
      watcher?.close()
    },
  }

  function startWatching(): void {
    watcher?.close()
    watcher = null
    watchedFolderIdentity = folderIdentity(commentsFolder)
    if (watchedFolderIdentity === null) return checkAgainLater()
    try {
      watcher = watch(commentsFolder, changeHappened)
      watcher.on('error', changeHappened)
    } catch {
      checkAgainLater()
    }
  }

  function changeHappened(): void {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(changesSettled, SETTLE_DELAY_MS)
  }

  function changesSettled(): void {
    const folderMovedOrReplaced = folderIdentity(commentsFolder) !== watchedFolderIdentity
    if (folderMovedOrReplaced) startWatching()
    onChange()
  }

  // Until the first comment, there's no folder to watch: look again every couple of seconds.
  function checkAgainLater(): void {
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => {
      startWatching()
      const folderAppeared = watchedFolderIdentity !== null
      if (folderAppeared) onChange()
    }, MISSING_FOLDER_CHECK_MS)
  }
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
