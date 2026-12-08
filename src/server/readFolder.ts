import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import type { Dirent, Stats } from 'node:fs'
import path from 'node:path'
import { readImageSize } from './imageSize.ts'
import type { ImageSize } from './imageSize.ts'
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
  /** Null when its size couldn't be read. */
  size: ImageSize | null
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
  /** A sub-page's starts with its page's, like "references/opal". */
  slug: string
  label: string
  note: string | null
  groups: Group[]
  loosePictures: Picture[]
  skippedPictureCount: number
  skippedCountStoppedEarly: boolean
  /** On a page with sub-pages, the newest of theirs counts too. */
  newestPictureTime: number | null
  /** The page a sub-page is under; null for any other page. */
  parentSlug: string | null
  /** The page's sub-pages, in order: its folders that hold only folders. */
  subPageSlugs: string[]
}

type EntryKind = 'folder' | 'picture' | 'note'
type Entry = { name: string; baseName: string; fullPath: string; kind: EntryKind }
/** A folder inside a page, with what's in it and its address part, unique among the page's folders. */
type InnerFolder = { entry: Entry; entries: Entry[]; slug: string }
/** Where a page sits: its address part, the page it's under, and address parts its loose pictures mustn't take. */
type PagePlace = { slug: string; parentSlug: string | null; takenPictureSlugs: string[] }
type SkipBudget = { filesLeft: number }
type SkippedCount = { count: number; stoppedEarly: boolean }
type ReadContext = { picturesFolder: string; realPicturesFolder: string; skipBudget: SkipBudget }

const PICTURE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const NOTE_FILE_NAME = 'note.md'
const NOTE_LENGTH_LIMIT = 20_000
const UNSORTED_SLUG = 'unsorted'
const UNSORTED_LABEL = 'Unsorted'
const SKIPPED_COUNT_FILE_LIMIT = 20_000

/** Reads a pictures folder into pages in order, each followed by its sub-pages, Unsorted last. Throws if unreadable. */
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
  const pageFolderSlugs = pageFolders.map((folder) => slugFromName(folder.name))
  const pageSlugs = makeSlugsUnique(hasLoosePictures ? [...pageFolderSlugs, UNSORTED_SLUG] : pageFolderSlugs)

  const pages: Page[] = []
  for (const [index, pageFolder] of pageFolders.entries()) {
    pages.push(...(await readPageAndItsSubPages(pageFolder, pageSlugs[index], context)))
  }
  if (hasLoosePictures) pages.push(await readUnsortedPage(rootEntries, pageSlugs[pageFolders.length], context))
  return pages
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

// Inside a page, a folder that holds folders but no pictures is a sub-page, listed right after the page; any other
// folder is a group. Sub-pages don't nest: inside one, every folder is a group.
async function readPageAndItsSubPages(pageFolder: Entry, slug: string, context: ReadContext): Promise<Page[]> {
  const entries = await listEntries(pageFolder.fullPath, context)
  const innerFolders = await readInnerFolders(entries, context)
  const subPageFolders = innerFolders.filter(holdsOnlyFolders)
  const groupFolders = innerFolders.filter((folder) => !holdsOnlyFolders(folder))
  // A loose picture's address would read as a sub-page's if they shared a name.
  const subPageOwnSlugs = subPageFolders.map((folder) => folder.slug)
  const pagePlace = { slug, parentSlug: null, takenPictureSlugs: subPageOwnSlugs }
  const page = await readPage(pageFolder, entries, groupFolders, pagePlace, context)

  const subPages: Page[] = []
  for (const subPageFolder of subPageFolders) subPages.push(await readSubPage(subPageFolder, slug, context))
  const pageWithSubPages: Page = {
    ...page,
    subPageSlugs: subPages.map((subPage) => subPage.slug),
    newestPictureTime: newestTimeOfPages([page, ...subPages]),
  }
  return [pageWithSubPages, ...subPages]
}

async function readSubPage(folder: InnerFolder, parentSlug: string, context: ReadContext): Promise<Page> {
  const place = { slug: `${parentSlug}/${folder.slug}`, parentSlug, takenPictureSlugs: [] }
  const groupFolders = await readInnerFolders(folder.entries, context)
  return readPage(folder.entry, folder.entries, groupFolders, place, context)
}

async function readPage(
  pageFolder: Entry,
  entries: Entry[],
  groupFolders: InnerFolder[],
  place: PagePlace,
  context: ReadContext,
): Promise<Page> {
  const groups: Group[] = []
  const skipped: SkippedCount = { count: 0, stoppedEarly: false }
  for (const groupFolder of groupFolders) {
    const { group, skippedInGroup } = await readGroup(groupFolder, context)
    groups.push(group)
    skipped.count += skippedInGroup.count
    skipped.stoppedEarly ||= skippedInGroup.stoppedEarly
  }
  const loosePictures = await readPictures(entries, context, place.takenPictureSlugs)
  const shownPictures = [...groups.flatMap((group) => group.pictures), ...loosePictures]

  return {
    isUnsorted: false,
    folderName: pageFolder.name,
    slug: place.slug,
    label: labelFromName(pageFolder.name),
    note: await readNote(entries),
    groups,
    loosePictures,
    skippedPictureCount: skipped.count,
    skippedCountStoppedEarly: skipped.stoppedEarly,
    newestPictureTime: newestModifiedTime(shownPictures),
    parentSlug: place.parentSlug,
    subPageSlugs: [],
  }
}

async function readGroup(
  groupFolder: InnerFolder,
  context: ReadContext,
): Promise<{ group: Group; skippedInGroup: SkippedCount }> {
  const { entry, entries, slug } = groupFolder
  const innerFolders = entries.filter((innerEntry) => innerEntry.kind === 'folder')
  const group: Group = {
    folderName: entry.name,
    slug,
    label: labelFromName(entry.name),
    note: await readNote(entries),
    pictures: await readPictures(entries, context),
  }
  const skippedInGroup = await countPicturesInFolders(innerFolders, context.skipBudget)
  return { group, skippedInGroup }
}

async function readUnsortedPage(rootEntries: Entry[], slug: string, context: ReadContext): Promise<Page> {
  const loosePictures = await readPictures(rootEntries, context)
  return {
    isUnsorted: true,
    folderName: null,
    slug,
    label: UNSORTED_LABEL,
    note: null,
    groups: [],
    loosePictures,
    skippedPictureCount: 0,
    skippedCountStoppedEarly: false,
    newestPictureTime: newestModifiedTime(loosePictures),
    parentSlug: null,
    subPageSlugs: [],
  }
}

// The folders in a page, in order, each with what's in it: that tells a sub-page from a group.
async function readInnerFolders(entries: Entry[], context: ReadContext): Promise<InnerFolder[]> {
  const folderEntries = sortEntries(entries.filter((entry) => entry.kind === 'folder'))
  const slugs = makeSlugsUnique(folderEntries.map((entry) => slugFromName(entry.name)))
  const listings = await Promise.all(folderEntries.map((entry) => listEntries(entry.fullPath, context)))
  return folderEntries.map((entry, index) => ({ entry, entries: listings[index], slug: slugs[index] }))
}

function holdsOnlyFolders(folder: InnerFolder): boolean {
  const holdsPictures = folder.entries.some((entry) => entry.kind === 'picture')
  const holdsFolders = folder.entries.some((entry) => entry.kind === 'folder')
  return holdsFolders && !holdsPictures
}

async function readPictures(entries: Entry[], context: ReadContext, takenSlugs: string[] = []): Promise<Picture[]> {
  const pictureEntries = sortEntries(entries.filter((entry) => entry.kind === 'picture'))
  const pictures = await Promise.all(pictureEntries.map((entry) => readPicture(entry, context)))
  const readablePictures = pictures.filter((picture) => picture !== null)
  return withUniqueSlugs(readablePictures, takenSlugs)
}

async function readPicture(entry: Entry, context: ReadContext): Promise<Picture | null> {
  let stats: Stats
  try {
    stats = await stat(entry.fullPath)
  } catch {
    return null // removed while the folder was being read
  }
  return {
    fileName: entry.name,
    slug: slugFromName(entry.baseName),
    label: labelFromName(entry.baseName),
    path: path.relative(context.picturesFolder, entry.fullPath).split(path.sep).join('/'),
    modified: Math.trunc(stats.mtimeMs),
    version: fileVersionOf(stats),
    size: await readImageSize(entry.fullPath, stats),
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

function withUniqueSlugs<T extends { slug: string }>(items: T[], takenSlugs: string[] = []): T[] {
  const uniqueSlugs = makeSlugsUnique(items.map((item) => item.slug), takenSlugs)
  return items.map((item, index) => ({ ...item, slug: uniqueSlugs[index] }))
}

function newestModifiedTime(pictures: Picture[]): number | null {
  if (pictures.length === 0) return null
  return pictures.reduce((newest, picture) => Math.max(newest, picture.modified), 0)
}

function newestTimeOfPages(pages: Page[]): number | null {
  const times = pages.map((page) => page.newestPictureTime).filter((time) => time !== null)
  return times.length === 0 ? null : Math.max(...times)
}

function fileVersionOf(stats: Stats): string {
  return [stats.mtimeMs, stats.ctimeMs, stats.size].map((value) => Math.trunc(value).toString(36)).join('.')
}
