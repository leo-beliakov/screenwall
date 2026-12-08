import { commentsPageSlugFor, prepareCommentsForPage } from './comments.ts'
import type { ShownComment } from './comments.ts'
import { createCommentStore } from './commentStore.ts'
import { appFolderFor, copyPathPrefixFor, displayPath, findPicturesFolder, isFolder } from './projects.ts'
import { readPicturesFolder } from './readFolder.ts'
import type { Page } from './readFolder.ts'
import type { RecentProject } from './settings.ts'

// What a project's page shows, read fresh from the project's folder, its comments and its settings.

/** Everything a project's page shows. */
export type ProjectData = {
  slug: string
  name: string
  folder: string
  folderExists: boolean
  copyPathPrefix: string
  pictureSize: number
  guidePath: string
  pages: Page[]
  comments: ShownComment[]
  unreadableCommentFiles: string[]
  commentsPageSlug: string
  commentsHidden: boolean
  foldedPages: string[]
}

export async function readProjectData(project: RecentProject, guideFile: string): Promise<ProjectData> {
  const folderExists = await isFolder(project.folder)
  const picturesFolder = folderExists ? await findPicturesFolder(project.folder) : project.folder
  const pages = folderExists ? await readPicturesFolder(picturesFolder).catch((): Page[] => []) : []
  const commentStore = createCommentStore(appFolderFor(project.folder))
  const { comments, unreadableFiles } = await commentStore.readComments()
  return {
    slug: project.slug,
    name: project.name,
    folder: displayPath(project.folder),
    folderExists,
    copyPathPrefix: copyPathPrefixFor(project.folder, picturesFolder),
    pictureSize: project.pictureSize,
    guidePath: displayPath(guideFile),
    pages,
    comments: prepareCommentsForPage(comments, pages),
    unreadableCommentFiles: unreadableFiles,
    commentsPageSlug: commentsPageSlugFor(pages),
    commentsHidden: project.commentsHidden,
    foldedPages: project.foldedPages,
  }
}
