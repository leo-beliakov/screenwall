import { stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// Which folder Screenwall shows for a folder you open, and what the project is called.

export const PICTURES_FOLDER_NAME = 'screenwall'

/** The opened folder's `screenwall` folder if it has one, otherwise the opened folder itself. */
export async function findPicturesFolder(openedFolder: string): Promise<string> {
  const innerFolder = path.join(openedFolder, PICTURES_FOLDER_NAME)
  return (await isFolder(innerFolder)) ? innerFolder : openedFolder
}

/** Named after the opened folder; a `screenwall` folder opened directly takes its parent folder's name. */
export function projectNameFor(openedFolder: string): string {
  return path.basename(appFolderFor(openedFolder)) || openedFolder
}

/** The folder a project is named after: the opened folder, or its parent if it's a `screenwall` folder itself. */
export function appFolderFor(openedFolder: string): string {
  return isPicturesFolderItself(openedFolder) ? path.dirname(openedFolder) : openedFolder
}

/** True for a `screenwall` folder, whatever the case of its name. */
export function isPicturesFolderItself(folder: string): boolean {
  return path.basename(folder).toLowerCase() === PICTURES_FOLDER_NAME
}

/** What "Copy path" puts before a picture's path: "screenwall/" from the opened folder, or the full path. */
export function copyPathPrefixFor(openedFolder: string, picturesFolder: string): string {
  const picturesFolderIsInside = picturesFolder !== openedFolder
  const prefix = picturesFolderIsInside ? path.relative(openedFolder, picturesFolder) : picturesFolder
  return `${prefix.split(path.sep).join('/')}/`
}

export async function isFolder(folder: string): Promise<boolean> {
  const stats = await stat(folder).catch(() => null)
  return stats?.isDirectory() ?? false
}

/** A path as people write it, with the home folder as "~". */
export function displayPath(fullPath: string): string {
  const home = os.homedir()
  const isInsideHome = fullPath === home || fullPath.startsWith(home + path.sep)
  return isInsideHome ? `~${fullPath.slice(home.length)}` : fullPath
}
