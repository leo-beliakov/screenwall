import { describe, expect, it } from 'vitest'
import type { CommentTarget, Group, Page, Picture, ProjectData, ShownComment } from './api.ts'
import { commentsForPanel, commentsWithPins } from './commentsOnWall.ts'

const welcome = picture('welcome')
const permissions = picture('permissions')
const onboarding = group('onboarding', [welcome, permissions])
const current = page('current', { groups: [onboarding], loosePictures: [picture('extra')] })
const settings = page('settings', { groups: [group('password', [picture('password_set')])] })

describe('commentsForPanel', () => {
  it('lists the page’s comments in the order they sit on it, each picture’s top to bottom', () => {
    const comments = [
      comment('loose', { picture: 'extra' }),
      comment('permissions', { group: 'onboarding', picture: 'permissions' }, { spot: spotAt(0.2) }),
      comment('welcome-low', { group: 'onboarding', picture: 'welcome' }, { spot: spotAt(0.8), status: 'question' }),
      comment('other-page', { page: 'settings' }),
      comment('welcome-high', { group: 'onboarding', picture: 'welcome' }, { spot: spotAt(0.1) }),
      comment('resolved', { group: 'onboarding', picture: 'welcome' }, { status: 'done' }),
      comment('group', { group: 'onboarding' }, { status: 'ready-for-review' }),
      comment('page', {}),
    ]

    const lists = commentsForPanel(project(comments), current)

    expect(idsOf(lists.yourTurn)).toEqual(['group', 'welcome-low'])
    expect(idsOf(lists.waitingOnAgent)).toEqual(['page', 'welcome-high', 'permissions', 'loose'])
    expect(idsOf(lists.resolved)).toEqual(['resolved'])
    expect(lists.notOnWall).toEqual([])
  })

  it('lists a comment whose picture went on its page, and one whose page went on every page', () => {
    const comments = [
      comment('picture-gone', { group: 'onboarding', picture: 'gone' }, { isFound: false }),
      comment('page-gone', { page: 'old' }, { isFound: false }),
      comment('resolved-and-gone', { page: 'old' }, { isFound: false, status: 'done' }),
    ]

    expect(idsOf(commentsForPanel(project(comments), current).notOnWall)).toEqual(['picture-gone', 'page-gone'])
    expect(idsOf(commentsForPanel(project(comments), settings).notOnWall)).toEqual(['page-gone'])
    expect(commentsForPanel(project(comments), current).resolved).toEqual([])
  })
})

describe('commentsWithPins', () => {
  it('pins open comments, resolved ones too while they show, and only the open one while comments are off', () => {
    const comments = [comment('open', {}), comment('resolved', {}, { status: 'done' })]

    const whileOn = { commentsHidden: false, showsResolved: false, openCommentId: null }
    const whileOff = { commentsHidden: true, showsResolved: true, openCommentId: 'resolved' }

    expect(idsOf(commentsWithPins(comments, whileOn))).toEqual(['open'])
    expect(idsOf(commentsWithPins(comments, { ...whileOn, showsResolved: true }))).toEqual(['open', 'resolved'])
    expect(idsOf(commentsWithPins(comments, whileOff))).toEqual(['resolved'])
  })
})

function spotAt(down: number) {
  return { across: 0.5, down }
}

function idsOf(comments: ShownComment[]): string[] {
  return comments.map((shown) => shown.id)
}

function project(comments: ShownComment[]): ProjectData {
  return {
    slug: 'demo',
    name: 'demo',
    folder: '/demo',
    folderExists: true,
    copyPathPrefix: '',
    pictureSize: 25,
    guidePath: '',
    pages: [current, settings],
    comments,
    unreadableCommentFiles: [],
    commentsPageSlug: 'comments',
    commentsHidden: false,
    foldedPages: [],
  }
}

function comment(id: string, target: Partial<CommentTarget>, parts: Partial<ShownComment> = {}): ShownComment {
  return {
    id,
    target: { page: 'current', group: null, picture: null, ...target },
    spot: null,
    sizeThen: null,
    copyName: null,
    messages: [{ id: 'first', from: 'you', text: id, at: 0, editedAt: null, isReadyForReview: false }],
    isDone: parts.status === 'done',
    revision: 1,
    createdAt: 0,
    agentRead: null,
    status: 'waiting-on-agent',
    isReadByAgent: false,
    isFound: true,
    changeableMessageIds: [],
    ...parts,
  }
}

function page(slug: string, parts: Partial<Page> = {}): Page {
  return {
    isUnsorted: false,
    folderName: slug,
    slug,
    label: slug,
    note: null,
    groups: [],
    loosePictures: [],
    skippedPictureCount: 0,
    skippedCountStoppedEarly: false,
    newestPictureTime: null,
    parentSlug: null,
    subPageSlugs: [],
    ...parts,
  }
}

function group(slug: string, pictures: Picture[]): Group {
  return { folderName: slug, slug, label: slug, note: null, pictures }
}

function picture(slug: string): Picture {
  const fileName = `${slug}.png`
  return { fileName, slug, label: slug, path: fileName, modified: 0, version: '0', size: { width: 100, height: 200 } }
}
