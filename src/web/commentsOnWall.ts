import { labelFromName } from '../server/names.ts'
import type { CommentTarget, Group, Page, Picture, ProjectData, ShownComment } from './api.ts'
import { addressOf, withComment } from './router.ts'

// Which comments show where on the wall, and each comment's own address.

/** Comments that aren't done: how many, and whether any of them is your turn. */
export type OpenCommentCount = { count: number; isAnyYourTurn: boolean }

/** What decides which pins show: whether comments are off, whether resolved ones show, and the open comment. */
export type PinsShown = { commentsHidden: boolean; showsResolved: boolean; openCommentId: string | null }

/** A page's comments as its panel lists them, each list in the order they show on the page. */
export type PanelComments = {
  yourTurn: ShownComment[]
  waitingOnAgent: ShownComment[]
  notOnWall: ShownComment[]
  resolved: ShownComment[]
}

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

/** The pins to show: comments that aren't done, and resolved ones too while they show, unless comments are off. The
 * open comment's pin always shows. */
export function commentsWithPins(comments: ShownComment[], shown: PinsShown): ShownComment[] {
  const { commentsHidden, showsResolved, openCommentId } = shown
  const isShownWhileOn = (comment: ShownComment) => showsResolved || comment.status !== 'done'
  return comments.filter((comment) => comment.id === openCommentId || (!commentsHidden && isShownWhileOn(comment)))
}

// The page's comments in the order they show on it. Those whose picture or group went are listed as not on the wall
// on their page, and those whose page went on every page, so none gets lost.
export function commentsForPanel(project: ProjectData, page: Page): PanelComments {
  const onWall = commentsInWallOrder(
    project.comments.filter((comment) => comment.isFound),
    page,
  )
  const openOnWall = onWall.filter((comment) => comment.status !== 'done')
  const notOnWall = project.comments.filter((comment) => {
    const isOpenAndLost = !comment.isFound && comment.status !== 'done'
    const belongsHere = comment.target.page === page.slug || !hasPage(project, comment.target.page)
    return isOpenAndLost && belongsHere
  })
  return {
    yourTurn: openOnWall.filter(isYourTurn),
    waitingOnAgent: openOnWall.filter((comment) => !isYourTurn(comment)),
    notOnWall,
    resolved: onWall.filter((comment) => comment.status === 'done'),
  }
}

// The page's own first, then each group's own and its pictures', top to bottom on each picture, then the loose
// pictures'.
function commentsInWallOrder(comments: ShownComment[], page: Page): ShownComment[] {
  const onPictures = (group: Group | null, pictures: Picture[]) =>
    pictures.flatMap((picture) => commentsOnPicture(comments, page, group, picture).sort(byHeightOnPicture))
  const onGroup = (group: Group) => [...commentsOnGroup(comments, page, group), ...onPictures(group, group.pictures)]
  return [
    ...commentsOnPageItself(comments, page),
    ...page.groups.flatMap(onGroup),
    ...onPictures(null, page.loosePictures),
  ]
}

function byHeightOnPicture(first: ShownComment, second: ShownComment): number {
  return (first.spot?.down ?? 0) - (second.spot?.down ?? 0)
}

function hasPage(project: ProjectData, pageSlug: string): boolean {
  return project.pages.some((page) => page.slug === pageSlug)
}

export function countOpenComments(comments: ShownComment[]): OpenCommentCount {
  const openComments = comments.filter((comment) => comment.status !== 'done')
  return { count: openComments.length, isAnyYourTurn: openComments.some(isYourTurn) }
}

/** A comment's own address: its picture open large, or its page. One not on the wall opens on its page, where the
 * panel lists it, or on the first page when its page is gone. */
export function addressOfComment(project: ProjectData, comment: ShownComment): string {
  const { page, group, picture } = comment.target
  if (!comment.isFound) {
    const pageSlug = hasPage(project, page) ? page : project.pages[0].slug
    return withComment(addressOf(project.slug, pageSlug), comment.id)
  }
  const isOnPicture = picture !== null
  const parts = isOnPicture ? [page, group, picture].filter((part) => part !== null) : [page]
  return withComment(addressOf(project.slug, ...parts), comment.id)
}

/** What a comment is on, by its labels on the wall, like ["Current", "Settings", "Password set"]. */
export function labelsOfTarget(project: ProjectData, target: CommentTarget): string[] {
  return [...labelsOfPageAddress(project, target.page), ...labelsBelowPage(project, target)]
}

/** What a comment is on within its page, like ["Settings", "Password set"]; none for the page itself. */
export function labelsBelowPage(project: ProjectData, target: CommentTarget): string[] {
  const page = project.pages.find((candidate) => candidate.slug === target.page)
  const group = target.group === null ? null : page?.groups.find((candidate) => candidate.slug === target.group)
  const picture = findPictureOfTarget(project, target)
  const groupLabel = target.group === null ? null : (group?.label ?? labelFromName(target.group))
  const pictureLabel = target.picture === null ? null : (picture?.label ?? labelFromName(target.picture))
  return [groupLabel, pictureLabel].filter((label) => label !== null)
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
