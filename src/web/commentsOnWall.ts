import { labelFromName } from '../server/names.ts'
import type { CommentTarget, Group, Page, Picture, ProjectData, ShownComment } from './api.ts'
import { addressOf, withComment } from './router.ts'

// Which comments show where on the wall, and each comment's own address.

/** Comments that aren't done: how many, and whether any of them is your turn. */
export type OpenCommentCount = { count: number; isAnyYourTurn: boolean }

export function isYourTurn(comment: ShownComment): boolean {
  return comment.status === 'question' || comment.status === 'ready-for-review'
}

export function commentsOnPicture(
  comments: ShownComment[],
  page: Page,
  group: Group | null,
  picture: Picture,
): ShownComment[] {
  const groupSlug = group?.slug ?? null
  return comments.filter(
    ({ target }) => target.page === page.slug && target.group === groupSlug && target.picture === picture.slug,
  )
}

export function commentsOnGroup(comments: ShownComment[], page: Page, group: Group): ShownComment[] {
  return comments.filter(
    ({ target }) => target.page === page.slug && target.group === group.slug && target.picture === null,
  )
}

export function commentsOnPageItself(comments: ShownComment[], page: Page): ShownComment[] {
  return comments.filter(({ target }) => target.page === page.slug && target.group === null && target.picture === null)
}

/** Every comment on a page, its groups and its pictures, that's on the wall. */
export function commentsAnywhereOnPage(comments: ShownComment[], page: Page): ShownComment[] {
  return comments.filter((comment) => comment.isFound && comment.target.page === page.slug)
}

/** Every comment anywhere on a page or its sub-pages that's on the wall. */
export function commentsOnPageAndItsSubPages(comments: ShownComment[], page: Page): ShownComment[] {
  const pageSlugs = [page.slug, ...page.subPageSlugs]
  return comments.filter((comment) => comment.isFound && pageSlugs.includes(comment.target.page))
}

/** The pins to show: comments that aren't done, unless comments are off. The open comment's pin always shows. */
export function commentsWithPins(
  comments: ShownComment[],
  commentsHidden: boolean,
  openCommentId: string | null,
): ShownComment[] {
  return comments.filter((comment) => comment.id === openCommentId || (!commentsHidden && comment.status !== 'done'))
}

export function countOpenComments(comments: ShownComment[]): OpenCommentCount {
  const openComments = comments.filter((comment) => comment.status !== 'done')
  return { count: openComments.length, isAnyYourTurn: openComments.some(isYourTurn) }
}

/** A comment's own address: its picture open large, or its page; one not on the wall opens on the Comments page. */
export function addressOfComment(project: ProjectData, comment: ShownComment): string {
  const { page, group, picture } = comment.target
  if (!comment.isFound) return withComment(addressOf(project.slug, project.commentsPageSlug), comment.id)
  const isOnPicture = picture !== null
  const parts = isOnPicture ? [page, group, picture].filter((part) => part !== null) : [page]
  return withComment(addressOf(project.slug, ...parts), comment.id)
}

/** What a comment is on, by its labels on the wall, like ["Current", "Settings", "Password set"]. */
export function labelsOfTarget(project: ProjectData, target: CommentTarget): string[] {
  const page = project.pages.find((candidate) => candidate.slug === target.page)
  const group = target.group === null ? null : page?.groups.find((candidate) => candidate.slug === target.group)
  const picture = findPictureOfTarget(project, target)
  const groupLabel = target.group === null ? null : (group?.label ?? labelFromName(target.group))
  const pictureLabel = target.picture === null ? null : (picture?.label ?? labelFromName(target.picture))
  return [...labelsOfPageAddress(project, target.page), groupLabel, pictureLabel].filter((label) => label !== null)
}

// A sub-page's address names its page first: "references/opal" is ["References", "Opal"].
function labelsOfPageAddress(project: ProjectData, pageAddress: string): string[] {
  const [topLevelSlug, subPageSlug] = pageAddress.split('/')
  const topLevelPage = project.pages.find((candidate) => candidate.slug === topLevelSlug)
  const topLevelLabel = topLevelPage?.label ?? labelFromName(topLevelSlug)
  if (subPageSlug === undefined) return [topLevelLabel]
  const subPage = project.pages.find((candidate) => candidate.slug === pageAddress)
  return [topLevelLabel, subPage?.label ?? labelFromName(subPageSlug)]
}

/** The picture a comment is on as it is now, or null if the comment isn't on a picture that's on the wall. */
export function findPictureOfTarget(project: ProjectData, target: CommentTarget): Picture | null {
  if (target.picture === null) return null
  const page = project.pages.find((candidate) => candidate.slug === target.page)
  if (!page) return null
  const group = target.group === null ? null : page.groups.find((candidate) => candidate.slug === target.group)
  if (group === undefined) return null
  const picturesThere = group ? group.pictures : page.loosePictures
  return picturesThere.find((candidate) => candidate.slug === target.picture) ?? null
}
