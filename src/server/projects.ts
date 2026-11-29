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
  const folderName = path.basename(openedFolder)
  const isPicturesFolderItself = folderName.toLowerCase() === PICTURES_FOLDER_NAME
  return (isPicturesFolderItself ? path.basename(path.dirname(openedFolder)) : folderName) || openedFolder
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
