import { realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { createCommentStore } from './commentStore.ts'
import { appFolderFor, findPicturesFolder } from './projects.ts'
import { isInsideFolder, isNoteFileName, isPictureFileName } from './readFolder.ts'
import {
  checkMethodReadsOnly,
  COPIES_PREFIX,
  decodeFileNames,
  decodePathSegment,
  FILES_PREFIX,
  RequestError,
  sendFile,
} from './requests.ts'
import type { SettingsStore } from './settings.ts'

// The files Screenwall hands out from open projects: pictures and notes inside a pictures folder, and the copies of
// pictures that comments keep. Nothing else, not even through a link.

/** Hands out a project's pictures and notes, and the copies of pictures its comments keep. */
export type ProjectFileRoutes = {
  serveProjectFile(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void>
  serveCommentCopy(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void>
}

export function createProjectFileRoutes(settings: SettingsStore): ProjectFileRoutes {
  return { serveProjectFile, serveCommentCopy }

  async function serveProjectFile(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    checkMethodReadsOnly(request)
    const [projectSegment = '', ...fileSegments] = url.pathname.slice(FILES_PREFIX.length).split('/')
    const project = settings.findProject(decodePathSegment(projectSegment) ?? '')
    const fileNames = decodeFileNames(fileSegments)
    if (!project || !fileNames) throw new RequestError(404, 'Not found.')
    const filePath = await resolveFileInsidePicturesFolder(project.folder, fileNames)
    if (!filePath) throw new RequestError(404, 'Not found.')
    await sendFile(request, response, filePath, 'no-cache')
  }

  // Copies of pictures are named after their content, so a browser can keep them for good.
  async function serveCommentCopy(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    checkMethodReadsOnly(request)
    const [projectSegment = '', copyName = '', ...moreSegments] = url.pathname.slice(COPIES_PREFIX.length).split('/')
    const project = settings.findProject(decodePathSegment(projectSegment) ?? '')
    const isOneFileName = moreSegments.length === 0
    const store = project && isOneFileName ? createCommentStore(appFolderFor(project.folder)) : null
    const copyFile = store ? await store.resolveCopyFile(copyName) : null
    if (!copyFile) throw new RequestError(404, 'Not found.')
    await sendFile(request, response, copyFile, 'public, max-age=31536000, immutable')
  }
}

/** The real path of a picture or note inside a project's pictures folder, after following links; null otherwise. */
async function resolveFileInsidePicturesFolder(openedFolder: string, fileNames: string[]): Promise<string | null> {
  try {
    const picturesFolder = await findPicturesFolder(openedFolder)
    const realPicturesFolder = await realpath(picturesFolder)
    const realFile = await realpath(path.join(picturesFolder, ...fileNames))
    const realName = path.basename(realFile)
    const isPictureOrNote = isPictureFileName(realName) || isNoteFileName(realName)
    const requestedName = fileNames[fileNames.length - 1]
    const askedForPictureOrNote = isPictureFileName(requestedName) || isNoteFileName(requestedName)
    if (!isInsideFolder(realFile, realPicturesFolder) || !isPictureOrNote || !askedForPictureOrNote) return null
    return (await stat(realFile)).isFile() ? realFile : null
  } catch {
    return null
  }
}
