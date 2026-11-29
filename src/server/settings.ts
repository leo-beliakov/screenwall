import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeSlugsUnique } from './names.ts'

// The only file Screenwall writes: recent projects and each project's picture size.

/** A project in the recent list: the folder that was opened, its address part and its picture size. */
export type RecentProject = {
  folder: string
  name: string
  slug: string
  lastOpened: number
  pictureSize: number
}

/** Reads and writes the settings file. Every call reads the file fresh, so two Screenwalls don't undo each other. */
export type SettingsStore = {
  listRecentProjects(): RecentProject[]
  findProject(slug: string): RecentProject | undefined
  recordProjectOpened(folder: string, name: string): RecentProject
  removeProject(slug: string): void
  setPictureSize(slug: string, size: number): void
}

type SettingsFile = { recentProjects: RecentProject[] }

export const DEFAULT_PICTURE_SIZE = 25
export const MIN_PICTURE_SIZE = 5
export const MAX_PICTURE_SIZE = 100
// Screenwall's own routes start with this, so no project may take it as its address.
const RESERVED_SLUGS = ['_screenwall']

export function defaultSettingsFilePath(): string {
  return process.env.SCREENWALL_SETTINGS_FILE ?? path.join(os.homedir(), '.config', 'screenwall', 'settings.json')
}

export function createSettingsStore(filePath: string): SettingsStore {
  function readSettings(): SettingsFile {
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
      const entries: unknown[] = Array.isArray(parsed?.recentProjects) ? parsed.recentProjects : []
      return { recentProjects: entries.filter(isRecentProject).map(withPictureSizeInRange) }
    } catch {
      return { recentProjects: [] }
    }
  }

  function writeSettings(settings: SettingsFile): void {
    mkdirSync(path.dirname(filePath), { recursive: true })
    const temporaryPath = `${filePath}.tmp`
    writeFileSync(temporaryPath, `${JSON.stringify(settings, null, 2)}\n`)
    renameSync(temporaryPath, filePath)
  }

  return {
    listRecentProjects() {
      return readSettings().recentProjects.sort((a, b) => b.lastOpened - a.lastOpened)
    },

    findProject(slug) {
      return readSettings().recentProjects.find((project) => project.slug === slug)
    },

    recordProjectOpened(folder, name) {
      const settings = readSettings()
      const existing = settings.recentProjects.find((project) => project.folder === folder)
      if (existing) {
        existing.lastOpened = Date.now()
        writeSettings(settings)
        return existing
      }
      const takenSlugs = [...RESERVED_SLUGS, ...settings.recentProjects.map((project) => project.slug)]
      const [slug] = makeSlugsUnique([name || 'project'], takenSlugs)
      const project: RecentProject = { folder, name, slug, lastOpened: Date.now(), pictureSize: DEFAULT_PICTURE_SIZE }
      settings.recentProjects.push(project)
      writeSettings(settings)
      return project
    },

    removeProject(slug) {
      const settings = readSettings()
      settings.recentProjects = settings.recentProjects.filter((project) => project.slug !== slug)
      writeSettings(settings)
    },

    setPictureSize(slug, size) {
      const settings = readSettings()
      const project = settings.recentProjects.find((candidate) => candidate.slug === slug)
      if (!project) return
      project.pictureSize = clampPictureSize(size)
      writeSettings(settings)
    },
  }
}

export function clampPictureSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_PICTURE_SIZE
  return Math.min(MAX_PICTURE_SIZE, Math.max(MIN_PICTURE_SIZE, Math.round(size)))
}

function isRecentProject(value: unknown): value is RecentProject {
  const project = value as RecentProject | null
  return (
    typeof project?.folder === 'string' &&
    typeof project.name === 'string' &&
    typeof project.slug === 'string' &&
    typeof project.lastOpened === 'number'
  )
}

function withPictureSizeInRange(project: RecentProject): RecentProject {
  return { ...project, pictureSize: clampPictureSize(project.pictureSize) }
}
