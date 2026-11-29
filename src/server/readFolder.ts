import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import type { Dirent, Stats } from 'node:fs'
import path from 'node:path'
import { readImageSize } from './imageSize.ts'
import { compareNames, labelFromName, makeSlugsUnique, slugFromName } from './names.ts'

// The heart of Screenwall: one function that turns a pictures folder into what the page shows. The folder rules
// are in docs/guide.md.

/** One picture: a state of a screen or a step of a flow. */
export type Picture = {
  /** The file's name on disk, like "2_password_set.png". */
  fileName: string
  slug: string
  label: string
  /** The path from the pictures folder, with "/" between folders. */
  path: string
  modified: number
  /** Changes whenever the file does, so the page never shows an old copy. */
  version: string
  width: number | null
  height: number | null
}

/** One row of pictures: a screen in its states, or a flow in order. */
export type Group = {
  folderName: string
  slug: string
  label: string
  note: string | null
  pictures: Picture[]
}

/** Groups looked at together, plus the page's loose pictures and how many pictures were skipped. */
export type Page = {
  /** Unsorted holds the pictures straight inside the pictures folder; it has no folder of its own. */
  isUnsorted: boolean
  folderName: string | null
  slug: string
  label: string
  note: string | null
  groups: Group[]
  loosePictures: Picture[]
  skippedPictureCount: number
  skippedCountStoppedEarly: boolean
  newestPictureTime: number | null
}

type EntryKind = 'folder' | 'picture' | 'note'
type Entry = { name: string; baseName: string; fullPath: string; kind: EntryKind }
type SkipBudget = { filesLeft: number }
type SkippedCount = { count: number; stoppedEarly: boolean }
type ReadContext = { picturesFolder: string; realPicturesFolder: string; skipBudget: SkipBudget }

const PICTURE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const NOTE_FILE_NAME = 'note.md'
const NOTE_LENGTH_LIMIT = 20_000
const UNSORTED_SLUG = 'unsorted'
const UNSORTED_LABEL = 'Unsorted'
const SKIPPED_COUNT_FILE_LIMIT = 20_000

/** Reads a pictures folder into pages, in order, with Unsorted last. Throws if the folder can't be read. */
export async function readPicturesFolder(
  picturesFolder: string,
  { skippedCountFileLimit = SKIPPED_COUNT_FILE_LIMIT } = {},
): Promise<Page[]> {
  const context: ReadContext = {
    picturesFolder,
    realPicturesFolder: await realpath(picturesFolder),
    skipBudget: { filesLeft: skippedCountFileLimit },
  }
  const rootEntries = await listEntries(picturesFolder, context)
  const pageFolders = sortEntries(rootEntries.filter((entry) => entry.kind === 'folder'))
  const hasLoosePictures = rootEntries.some((entry) => entry.kind === 'picture')

  const pages: Page[] = []
  for (const pageFolder of pageFolders) pages.push(await readPage(pageFolder, context))
  if (hasLoosePictures) pages.push(await readUnsortedPage(rootEntries, context))
  return withUniqueSlugs(pages)
}

/** PNG, JPEG, WebP and GIF files count as pictures, whatever the case of their extension; dot files never do. */
export function isPictureFileName(name: string): boolean {
  return !name.startsWith('.') && PICTURE_EXTENSIONS.has(path.extname(name).toLowerCase())
}

export function isNoteFileName(name: string): boolean {
  return name.toLowerCase() === NOTE_FILE_NAME
}

/** True if a resolved path is inside a resolved folder (not the folder itself). */
export function isInsideFolder(resolvedPath: string, resolvedFolder: string): boolean {
  return resolvedPath.startsWith(resolvedFolder.endsWith(path.sep) ? resolvedFolder : resolvedFolder + path.sep)
}

async function readPage(pageFolder: Entry, context: ReadContext): Promise<Page> {
  const entries = await listEntries(pageFolder.fullPath, context)
  const groupFolders = sortEntries(entries.filter((entry) => entry.kind === 'folder'))

  const groups: Group[] = []
  const skipped: SkippedCount = { count: 0, stoppedEarly: false }
  for (const groupFolder of groupFolders) {
    const { group, skippedInGroup } = await readGroup(groupFolder, context)
    groups.push(group)
    skipped.count += skippedInGroup.count
    skipped.stoppedEarly ||= skippedInGroup.stoppedEarly
  }
  const loosePictures = await readPictures(entries, context)
  const shownPictures = [...groups.flatMap((group) => group.pictures), ...loosePictures]

  return {
    isUnsorted: false,
    folderName: pageFolder.name,
    slug: slugFromName(pageFolder.name),
    label: labelFromName(pageFolder.name),
    note: await readNote(entries),
    groups: withUniqueSlugs(groups),
    loosePictures,
    skippedPictureCount: skipped.count,
    skippedCountStoppedEarly: skipped.stoppedEarly,
    newestPictureTime: newestModifiedTime(shownPictures),
  }
}

async function readGroup(groupFolder: Entry, context: ReadContext): Promise<{ group: Group; skippedInGroup: SkippedCount }> {
  const entries = await listEntries(groupFolder.fullPath, context)
  const innerFolders = entries.filter((entry) => entry.kind === 'folder')
  const group: Group = {
    folderName: groupFolder.name,
    slug: slugFromName(groupFolder.name),
    label: labelFromName(groupFolder.name),
    note: await readNote(entries),
    pictures: await readPictures(entries, context),
  }
  const skippedInGroup = await countPicturesInFolders(innerFolders, context.skipBudget)
  return { group, skippedInGroup }
}

async function readUnsortedPage(rootEntries: Entry[], context: ReadContext): Promise<Page> {
  const loosePictures = await readPictures(rootEntries, context)
  return {
    isUnsorted: true,
    folderName: null,
    slug: UNSORTED_SLUG,
    label: UNSORTED_LABEL,
    note: null,
    groups: [],
    loosePictures,
    skippedPictureCount: 0,
    skippedCountStoppedEarly: false,
    newestPictureTime: newestModifiedTime(loosePictures),
  }
}

async function readPictures(entries: Entry[], context: ReadContext): Promise<Picture[]> {
  const pictureEntries = sortEntries(entries.filter((entry) => entry.kind === 'picture'))
  const pictures = await Promise.all(pictureEntries.map((entry) => readPicture(entry, context)))
  const readablePictures = pictures.filter((picture) => picture !== null)
  return withUniqueSlugs(readablePictures)
}

async function readPicture(entry: Entry, context: ReadContext): Promise<Picture | null> {
  let stats: Stats
  try {
    stats = await stat(entry.fullPath)
  } catch {
    return null // removed while the folder was being read
  }
  const size = await readImageSize(entry.fullPath, stats)
  return {
    fileName: entry.name,
    slug: slugFromName(entry.baseName),
    label: labelFromName(entry.baseName),
    path: path.relative(context.picturesFolder, entry.fullPath).split(path.sep).join('/'),
    modified: Math.trunc(stats.mtimeMs),
    version: fileVersionOf(stats),
    width: size?.width ?? null,
    height: size?.height ?? null,
  }
}

async function readNote(entries: Entry[]): Promise<string | null> {
  const noteEntry = entries.find((entry) => entry.kind === 'note')
  if (!noteEntry) return null
  const text = await readFile(noteEntry.fullPath, 'utf8').catch(() => '')
  const note = text.trim().slice(0, NOTE_LENGTH_LIMIT)
  return note === '' ? null : note
}

// Pictures in folders inside a group aren't shown, only counted. Counting stops after a fixed number of files, so
// opening a huge folder by mistake stays fast.
async function countPicturesInFolders(folders: Entry[], budget: SkipBudget): Promise<SkippedCount> {
  let count = 0
  const foldersToCount = folders.map((folder) => folder.fullPath)
  while (foldersToCount.length > 0) {
    const folder = foldersToCount.pop() as string
    const dirents = await readdir(folder, { withFileTypes: true }).catch((): Dirent[] => [])
    for (const dirent of dirents) {
      if (budget.filesLeft <= 0) return { count, stoppedEarly: true }
      budget.filesLeft--
      if (dirent.name.startsWith('.')) continue
      if (dirent.isDirectory()) foldersToCount.push(path.join(folder, dirent.name))
      else if (dirent.isFile() && isPictureFileName(dirent.name)) count++
    }
  }
  return { count, stoppedEarly: false }
}

async function listEntries(folder: string, context: ReadContext): Promise<Entry[]> {
  const dirents = await readdir(folder, { withFileTypes: true }).catch((): Dirent[] => [])
  const visibleDirents = dirents.filter((dirent) => !dirent.name.startsWith('.'))
  const entries = await Promise.all(visibleDirents.map((dirent) => toEntry(dirent, folder, context)))
  return entries.filter((entry) => entry !== null)
}

async function toEntry(dirent: Dirent, folder: string, context: ReadContext): Promise<Entry | null> {
  const fullPath = path.join(folder, dirent.name)
  const kind = dirent.isSymbolicLink()
    ? await kindOfLinkTarget(fullPath, dirent.name, context)
    : kindOfEntry(dirent.isDirectory(), dirent.isFile(), dirent.name)
  if (kind === null) return null
  const baseName = kind === 'picture' ? dirent.name.slice(0, -path.extname(dirent.name).length) : dirent.name
  return { name: dirent.name, baseName, fullPath, kind }
}

function kindOfEntry(isDirectory: boolean, isFile: boolean, name: string): EntryKind | null {
  if (isDirectory) return 'folder'
  if (!isFile) return null
  if (isPictureFileName(name)) return 'picture'
  if (isNoteFileName(name)) return 'note'
  return null
}

// A link counts only if it leads somewhere inside the pictures folder, to the same kind of file: the server hands
// out nothing else.
async function kindOfLinkTarget(fullPath: string, name: string, context: ReadContext): Promise<EntryKind | null> {
  try {
    const target = await realpath(fullPath)
    if (!isInsideFolder(target, context.realPicturesFolder)) return null
    const targetStats = await stat(target)
    const kind = kindOfEntry(targetStats.isDirectory(), targetStats.isFile(), name)
    const targetKind = kindOfEntry(targetStats.isDirectory(), targetStats.isFile(), path.basename(target))
    return kind === targetKind ? kind : null
  } catch {
    return null
  }
}

function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => compareNames(a.baseName, b.baseName) || compareNames(a.name, b.name))
}

function withUniqueSlugs<T extends { slug: string }>(items: T[]): T[] {
  const uniqueSlugs = makeSlugsUnique(items.map((item) => item.slug))
  return items.map((item, index) => ({ ...item, slug: uniqueSlugs[index] }))
}

function newestModifiedTime(pictures: Picture[]): number | null {
  if (pictures.length === 0) return null
  return pictures.reduce((newest, picture) => Math.max(newest, picture.modified), 0)
}

function fileVersionOf(stats: Stats): string {
  return [stats.mtimeMs, stats.ctimeMs, stats.size].map((value) => Math.trunc(value).toString(36)).join('.')
}
