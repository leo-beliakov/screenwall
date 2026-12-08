import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  commentsPageSlugFor,
  commentStatusOf,
  commentToken,
  isReadByAgent,
  parseCommentSpot,
  parseCommentTarget,
  prepareCommentsForPage,
} from './comments.ts'
import type { CommentError, StoredComment } from './comments.ts'
import { createCommentStore } from './commentStore.ts'
import type { CommentStore, NewComment } from './commentStore.ts'
import { readPicturesFolder } from './readFolder.ts'
import { addToFolder, makeTempFolder, pngHeader, removeTempFolder, setModifiedTime } from './testFolders.ts'

const tempFolders: string[] = []

afterEach(() => {
  tempFolders.splice(0).forEach(removeTempFolder)
})

function makeApp(): { appFolder: string; store: CommentStore } {
  const appFolder = makeTempFolder({
    'screenwall/1_current/1_settings/1_no_password.png': pngHeader(100, 200),
    'screenwall/1_current/1_settings/2_password_set.png': pngHeader(100, 300),
    'screenwall/1_current/welcome.png': pngHeader(100, 100),
  })
  tempFolders.push(appFolder)
  return { appFolder, store: createCommentStore(appFolder) }
}

function pictureComment(appFolder: string, picture = '2_password_set.png', text = 'Move it lower.'): NewComment {
  return {
    target: { page: 'current', group: 'settings', picture: picture.replace(/^\d+_/, '').replace(/\.png$/, '') },
    spot: { across: 0.5, down: 1.2 },
    sizeThen: { width: 100, height: 300 },
    pictureFile: path.join(appFolder, 'screenwall/1_current/1_settings', picture),
    text,
  }
}

function groupComment(text = 'Settings needs a search.', group = 'settings'): NewComment {
  const target = { page: 'current', group, picture: null }
  return { target, spot: null, sizeThen: null, pictureFile: null, text }
}

function pageComment(text = 'Too busy.'): NewComment {
  return { ...groupComment(text), target: { page: 'current', group: null, picture: null } }
}

// Copies made or reused in the last minute stay, so tests about removing them make them older.
function makeCopiesOld(appFolder: string): void {
  makeFilesOld(path.join(appFolder, '.screenwall/comments/pictures'))
}

function makeDeletedCommentsOld(appFolder: string): void {
  makeFilesOld(path.join(appFolder, '.screenwall/comments/deleted'))
}

function makeFilesOld(folder: string): void {
  for (const name of readdirSync(folder)) setModifiedTime(path.join(folder, name), new Date(2026, 0, 1))
}

function readCopyNames(appFolder: string): string[] {
  return readdirSync(path.join(appFolder, '.screenwall/comments/pictures')).sort()
}

async function caughtError(promise: Promise<unknown>): Promise<CommentError> {
  try {
    await promise
  } catch (error) {
    return error as CommentError
  }
  throw new Error('Expected the promise to be refused.')
}

describe('starting a comment', () => {
  it('writes one file in .screenwall/comments, behind a .gitignore that ignores everything', async () => {
    const { appFolder, store } = makeApp()

    const comment = await store.startComment(pictureComment(appFolder))

    const gitignore = readFileSync(path.join(appFolder, '.screenwall/.gitignore'), 'utf8')
    expect(gitignore.split('\n')).toContain('*')
    expect(existsSync(path.join(appFolder, '.screenwall/comments', `${comment.id}.json`))).toBe(true)
    expect(comment.id).toMatch(/^[a-z0-9]{6}$/)
    expect(comment.revision).toBe(1)
    expect(commentStatusOf(comment)).toBe('waiting-on-agent')
    expect((await store.readComments()).comments).toEqual([comment])
  })

  it('doesn’t put the .gitignore back once .screenwall is there', async () => {
    const { appFolder, store } = makeApp()
    await store.startComment(groupComment())
    rmSync(path.join(appFolder, '.screenwall/.gitignore'))

    await store.startComment(groupComment('Another one.'))

    expect(existsSync(path.join(appFolder, '.screenwall/.gitignore'))).toBe(false)
  })

  it('keeps one copy of a picture, named after its content, for every comment on that version', async () => {
    const { appFolder, store } = makeApp()

    const first = await store.startComment(pictureComment(appFolder))
    const second = await store.startComment(pictureComment(appFolder, '2_password_set.png', 'And the title.'))
    const third = await store.startComment(pictureComment(appFolder, '1_no_password.png'))

    expect(first.copyName).toMatch(/^[0-9a-f]{16}\.png$/)
    expect(second.copyName).toBe(first.copyName)
    expect(third.copyName).not.toBe(first.copyName)
    expect(readdirSync(path.join(appFolder, '.screenwall/comments/pictures')).sort()).toEqual(
      [first.copyName, third.copyName].sort(),
    )
  })

  it('needs a spot on a picture, keeps it on the picture, and has none on a group or page', async () => {
    const { appFolder, store } = makeApp()

    const refused = await caughtError(store.startComment({ ...pictureComment(appFolder), spot: null }))
    const group = await store.startComment({ ...groupComment(), spot: { across: 0.5, down: 0.5 } })

    expect(refused.reason).toBe('refused')
    expect(group.spot).toBeNull()
    expect(parseCommentSpot({ across: 1.4, down: -2 })).toEqual({ across: 1, down: 0 })
  })

  it('refuses empty messages and addresses that could climb out of a folder', async () => {
    const { store } = makeApp()

    const empty = await caughtError(store.startComment(groupComment('   ')))

    expect(empty.message).toBe('Write something first.')
    expect(() => parseCommentTarget({ page: '..', group: null, picture: null })).toThrow()
    expect(() => parseCommentTarget({ page: 'current', group: 'a/b', picture: null })).toThrow()
    expect(() => parseCommentTarget({ page: 'current' })).toThrow()
  })

  it('takes a sub-page’s address, its page’s name and its own, but no deeper one', () => {
    const onSubPage = { page: 'references/opal', group: 'setup', picture: 'welcome' }

    expect(parseCommentTarget(onSubPage)).toEqual(onSubPage)
    expect(() => parseCommentTarget({ page: 'references/opal/setup', group: null, picture: null })).toThrow()
    expect(() => parseCommentTarget({ page: 'references/..', group: null, picture: null })).toThrow()
    expect(() => parseCommentTarget({ page: '/opal', group: null, picture: null })).toThrow()
  })
})

describe('whose turn it is', () => {
  it('goes to whoever didn’t write last, and only you mark it done', async () => {
    const { store } = makeApp()
    const comment = await store.startComment(groupComment())

    const asked = await store.answerAsAgent(commentToken(comment), 'Search for what?', false)
    const answered = await store.addMessageFromYou(comment.id, 'Settings by name.')
    const fixed = await store.answerAsAgent(commentToken(answered), 'Added a search field.', true)
    const done = await store.setDone(comment.id, true)
    const reopened = await store.addMessageFromYou(comment.id, 'It should also find pages.')

    expect(commentStatusOf(asked)).toBe('question')
    expect(commentStatusOf(answered)).toBe('waiting-on-agent')
    expect(commentStatusOf(fixed)).toBe('ready-for-review')
    expect(commentStatusOf(done)).toBe('done')
    expect(commentStatusOf(reopened)).toBe('waiting-on-agent')
    expect(reopened.messages.map((message) => message.from)).toEqual(['you', 'agent', 'you', 'agent', 'you'])
  })

  it('refuses an agent’s answer to a comment that changed since it read it, and shows it as it is now', async () => {
    const { store } = makeApp()
    const comment = await store.startComment(groupComment())
    const tokenTheAgentRead = commentToken(comment)
    await store.addMessageFromYou(comment.id, 'Also sort it.')

    const refused = await caughtError(store.answerAsAgent(tokenTheAgentRead, 'Added search.', true))

    expect(refused.reason).toBe('stale')
    expect(refused.comment?.messages).toHaveLength(2)
    expect(commentToken(refused.comment as StoredComment)).toBe(`${comment.id}@2`)
    expect((await store.readComments()).comments[0].messages).toHaveLength(2)
  })

  it('refuses a second agent answering with the same id after the first one did', async () => {
    const { store } = makeApp()
    const comment = await store.startComment(groupComment())

    await store.answerAsAgent(commentToken(comment), 'Added search.', true)
    const second = await caughtError(store.answerAsAgent(commentToken(comment), 'Added search too.', true))

    expect(second.reason).toBe('stale')
  })

  it('refuses answers to done comments, unknown ids and ids without their number', async () => {
    const { store } = makeApp()
    const comment = await store.startComment(groupComment())
    const done = await store.setDone(comment.id, true)

    const toDone = await caughtError(store.answerAsAgent(commentToken(done), 'Fixed.', true))
    const unknown = await caughtError(store.answerAsAgent('zzzzzz@1', 'Fixed.', true))
    const withoutNumber = await caughtError(store.answerAsAgent(comment.id, 'Fixed.', true))

    expect(toDone.reason).toBe('refused')
    expect(unknown.reason).toBe('not-found')
    expect(withoutNumber.message).toContain('like k3x9m2@3')
  })

  it('records when an agent read a comment, without counting it as a change', async () => {
    const { store } = makeApp()
    const comment = await store.startComment(groupComment())

    await store.recordAgentRead([comment])
    const [read] = (await store.readComments()).comments
    const changed = await store.addMessageFromYou(comment.id, 'One more thing.')

    expect(read.revision).toBe(1)
    expect(isReadByAgent(read)).toBe(true)
    expect(isReadByAgent(changed)).toBe(false)
  })

  it('doesn’t record a read of a version the agent wasn’t shown', async () => {
    const { store } = makeApp()
    const comment = await store.startComment(groupComment())
    await store.addMessageFromYou(comment.id, 'Changed while the agent was listing.')

    await store.recordAgentRead([comment])

    expect(isReadByAgent((await store.readComments()).comments[0])).toBe(false)
  })
})

describe('changing your messages', () => {
  it('lets you change and delete only the messages the agent hasn’t answered', async () => {
    const { store } = makeApp()
    const comment = await store.startComment(groupComment())
    const answered = await store.answerAsAgent(commentToken(comment), 'Search for what?', false)
    const withReply = await store.addMessageFromYou(comment.id, 'By name.')
    const [firstMessage, , reply] = withReply.messages

    const edited = await store.editMessageFromYou(comment.id, reply.id, 'By name or by page.')
    const refused = await caughtError(store.editMessageFromYou(comment.id, firstMessage.id, 'Rewritten.'))
    const deleteRefused = await caughtError(store.deleteMessageFromYou(comment.id, firstMessage.id))

    expect(answered.revision).toBe(2)
    expect(edited.messages[2].text).toBe('By name or by page.')
    expect(edited.messages[2].editedAt).not.toBeNull()
    expect(refused.reason).toBe('refused')
    expect(deleteRefused.reason).toBe('refused')
  })

  it('deletes the comment along with its only message, and can bring it back', async () => {
    const { appFolder, store } = makeApp()
    const comment = await store.startComment(groupComment())

    const whatsLeft = await store.deleteMessageFromYou(comment.id, comment.messages[0].id)
    const isFileLeft = existsSync(path.join(appFolder, '.screenwall/comments', `${comment.id}.json`))
    const restored = await store.restoreComment(comment.id)

    expect(whatsLeft).toBeNull()
    expect(isFileLeft).toBe(false)
    expect(restored).toEqual(comment)
  })
})

describe('deleting a whole comment', () => {
  it('deletes a comment the agent has answered, and can bring it back as it was, with its copy', async () => {
    const { appFolder, store } = makeApp()
    const kept = await store.startComment(pictureComment(appFolder))
    const deleted = await store.startComment(pictureComment(appFolder, '1_no_password.png'))
    const answered = await store.answerAsAgent(commentToken(deleted), 'Made the lock icon bigger.', true)
    makeCopiesOld(appFolder)

    await store.deleteComment(deleted.id)
    const idsAfterDeleting = (await store.readComments()).comments.map((comment) => comment.id)
    const restored = await store.restoreComment(deleted.id)
    const idsAfterRestoring = (await store.readComments()).comments.map((comment) => comment.id)

    expect(idsAfterDeleting).toEqual([kept.id])
    expect(restored).toEqual(answered)
    expect(idsAfterRestoring.sort()).toEqual([kept.id, deleted.id].sort())
    expect(readCopyNames(appFolder)).toEqual([kept.copyName, deleted.copyName].sort())
  })

  it('removes a comment for good a minute after it was deleted, and the copy no other comment uses', async () => {
    const { appFolder, store } = makeApp()
    const kept = await store.startComment(pictureComment(appFolder))
    const deleted = await store.startComment(pictureComment(appFolder, '1_no_password.png'))
    makeCopiesOld(appFolder)
    await store.deleteComment(deleted.id)
    makeDeletedCommentsOld(appFolder)

    await store.removeOldDeletedComments()
    const refused = await caughtError(store.restoreComment(deleted.id))

    expect(refused.reason).toBe('not-found')
    expect(readCopyNames(appFolder)).toEqual([kept.copyName])
  })
})

describe('clearing done comments', () => {
  it('deletes done comments, and the copies no other comment uses once they’re gone for good', async () => {
    const { appFolder, store } = makeApp()
    const kept = await store.startComment(pictureComment(appFolder))
    const sharingCopy = await store.startComment(pictureComment(appFolder, '2_password_set.png', 'Shares the copy.'))
    const ownCopy = await store.startComment(pictureComment(appFolder, '1_no_password.png'))
    await store.setDone(sharingCopy.id, true)
    await store.setDone(ownCopy.id, true)
    makeCopiesOld(appFolder)

    const clearedCount = await store.clearDoneComments()
    makeDeletedCommentsOld(appFolder)
    await store.removeOldDeletedComments()

    expect(clearedCount).toBe(2)
    expect((await store.readComments()).comments.map((comment) => comment.id)).toEqual([kept.id])
    expect(readCopyNames(appFolder)).toEqual([kept.copyName])
  })

  it('removes no copies while a comment file can’t be read', async () => {
    const { appFolder, store } = makeApp()
    const comment = await store.startComment(pictureComment(appFolder))
    await store.setDone(comment.id, true)
    const copiesFolder = path.join(appFolder, '.screenwall/comments/pictures')
    setModifiedTime(path.join(copiesFolder, comment.copyName as string), new Date(2026, 0, 1))
    writeFileSync(path.join(appFolder, '.screenwall/comments/broken.json'), '{ not json')

    await store.clearDoneComments()

    expect(readdirSync(copiesFolder)).toEqual([comment.copyName])
    expect((await store.readComments()).unreadableFiles).toEqual(['broken.json'])
  })
})

describe('moving comments', () => {
  it('moves every comment on an address and inside it, and keeps their ids answerable', async () => {
    const { appFolder, store } = makeApp()
    const onPicture = await store.startComment(pictureComment(appFolder))
    const onGroup = await store.startComment(groupComment())

    const moved = await store.moveComments(['current', 'settings'], ['current', 'preferences'])

    const targets = Object.fromEntries(moved.map((comment) => [comment.id, comment.target]))
    expect(targets[onPicture.id]).toEqual({ page: 'current', group: 'preferences', picture: 'password_set' })
    expect(targets[onGroup.id]).toEqual({ page: 'current', group: 'preferences', picture: null })
    await expect(store.answerAsAgent(commentToken(onPicture), 'Moved it lower.', true)).resolves.toBeTruthy()
  })

  it('moves nothing if a comment would end up on the wrong kind of thing', async () => {
    const { appFolder, store } = makeApp()
    await store.startComment(pictureComment(appFolder))
    await store.startComment(groupComment())

    const refused = await caughtError(store.moveComments(['current', 'settings'], ['settings']))

    expect(refused.message).toContain('Nothing moved')
    const targets = (await store.readComments()).comments.map((comment) => comment.target.group)
    expect(targets).toEqual(['settings', 'settings'])
  })
})

describe('moving comments onto a sub-page', () => {
  it('moves comments onto a sub-page and back, each keeping its kind', async () => {
    const { appFolder, store } = makeApp()
    const onPicture = await store.startComment(pictureComment(appFolder))
    const onGroup = await store.startComment(groupComment())
    const onPage = await store.startComment(pageComment())

    const ontoSubPage = await store.moveComments(['current'], ['references', 'opal'])
    const backAgain = await store.moveComments(['references', 'opal'], ['current'])

    const targetsOnSubPage = Object.fromEntries(ontoSubPage.map((comment) => [comment.id, comment.target]))
    expect(targetsOnSubPage[onPicture.id]).toEqual({
      page: 'references/opal',
      group: 'settings',
      picture: 'password_set',
    })
    expect(targetsOnSubPage[onGroup.id]).toEqual({ page: 'references/opal', group: 'settings', picture: null })
    expect(targetsOnSubPage[onPage.id]).toEqual({ page: 'references/opal', group: null, picture: null })
    expect(backAgain.map((comment) => comment.target.page)).toEqual(['current', 'current', 'current'])
  })
})

describe('comments on the wall', () => {
  it('finds a comment on a sub-page’s picture', async () => {
    const appFolder = makeTempFolder({ 'screenwall/9_references/1_opal/1_setup/1_welcome.png': pngHeader(100, 200) })
    tempFolders.push(appFolder)
    const store = createCommentStore(appFolder)
    await store.startComment({
      target: { page: 'references/opal', group: 'setup', picture: 'welcome' },
      spot: { across: 0.5, down: 0.5 },
      sizeThen: { width: 100, height: 200 },
      pictureFile: path.join(appFolder, 'screenwall/9_references/1_opal/1_setup/1_welcome.png'),
      text: 'Their welcome is shorter.',
    })
    const pages = await readPicturesFolder(path.join(appFolder, 'screenwall'))

    const shown = prepareCommentsForPage((await store.readComments()).comments, pages)

    expect(shown.map((comment) => comment.isFound)).toEqual([true])
  })

  it('finds what each comment is on by its exact address, and puts the rest in Not found, last', async () => {
    const { appFolder, store } = makeApp()
    const onPicture = await store.startComment(pictureComment(appFolder))
    const onPage = await store.startComment(pageComment())
    const onGone = await store.startComment(groupComment('On a group that’s gone.', 'gone'))
    const onLoose = await store.startComment({
      ...pictureComment(appFolder),
      target: { page: 'current', group: null, picture: 'welcome' },
      pictureFile: path.join(appFolder, 'screenwall/1_current/welcome.png'),
    })
    const pages = await readPicturesFolder(path.join(appFolder, 'screenwall'))

    const shown = prepareCommentsForPage((await store.readComments()).comments, pages)

    expect(shown.map((comment) => comment.id)).toEqual([onPage.id, onPicture.id, onLoose.id, onGone.id])
    expect(shown.map((comment) => comment.isFound)).toEqual([true, true, true, false])
  })

  it('finds a picture again when it comes back, by its name without the order number or extension', async () => {
    const { appFolder, store } = makeApp()
    await store.startComment(pictureComment(appFolder))
    const picturesFolder = path.join(appFolder, 'screenwall')
    rmSync(path.join(picturesFolder, '1_current/1_settings/2_password_set.png'))
    const pagesWithoutIt = await readPicturesFolder(picturesFolder)
    addToFolder(picturesFolder, { '1_current/1_settings/5_password_set.webp': '' })
    const pagesWithItBack = await readPicturesFolder(picturesFolder)
    const { comments } = await store.readComments()

    expect(prepareCommentsForPage(comments, pagesWithoutIt)[0].isFound).toBe(false)
    expect(prepareCommentsForPage(comments, pagesWithItBack)[0].isFound).toBe(true)
  })

  it('gives the Comments page an address no page has', async () => {
    const plain = makeTempFolder({ '1_current/a.png': '' })
    const withCommentsPage = makeTempFolder({ '1_current/a.png': '', '2_comments/b.png': '' })
    tempFolders.push(plain, withCommentsPage)

    expect(commentsPageSlugFor(await readPicturesFolder(plain))).toBe('comments')
    expect(commentsPageSlugFor(await readPicturesFolder(withCommentsPage))).toBe('comments-2')
  })
})
