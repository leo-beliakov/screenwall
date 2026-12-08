import { renameSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { commentStatusOf, commentToken, isReadByAgent } from './comments.ts'
import type { StoredComment } from './comments.ts'
import { createCommentStore } from './commentStore.ts'
import type { CommentStore } from './commentStore.ts'
import { runCommentsCommand } from './commentsCommand.ts'
import { displayPath } from './projects.ts'
import { makeTempFolder, pngHeader, removeTempFolder } from './testFolders.ts'

const tempFolders: string[] = []

afterEach(() => {
  tempFolders.splice(0).forEach(removeTempFolder)
})

type CommandResult = { exitCode: number; output: string; errors: string }

function makeApp(): { appFolder: string; store: CommentStore } {
  const appFolder = makeTempFolder({
    'screenwall/1_current/1_settings/2_password_set.png': pngHeader(1000, 2000),
    'screenwall/1_current/2_home/1_empty.png': pngHeader(1000, 2000),
    'src/': '',
  })
  tempFolders.push(appFolder)
  return { appFolder, store: createCommentStore(appFolder) }
}

async function run(workingFolder: string, ...commandArguments: string[]): Promise<CommandResult> {
  const output: string[] = []
  const errors: string[] = []
  const print = (text: string) => output.push(text)
  const printError = (text: string) => errors.push(text)
  const exitCode = await runCommentsCommand(commandArguments, { workingFolder, print, printError })
  return { exitCode, output: output.join('\n'), errors: errors.join('\n') }
}

// A message counts as new once it's later than the agent's read, and both are timed to the millisecond.
async function waitForTheClockToTick(): Promise<void> {
  const startedAt = Date.now()
  while (Date.now() === startedAt) await new Promise((resolve) => setTimeout(resolve, 1))
}

function startCommentOnPicture(appFolder: string, store: CommentStore, text = 'Move the button lower.') {
  return store.startComment({
    target: { page: 'current', group: 'settings', picture: 'password_set' },
    spot: { across: 0.5, down: 1.8 },
    sizeThen: { width: 1000, height: 2000 },
    pictureFile: path.join(appFolder, 'screenwall/1_current/1_settings/2_password_set.png'),
    text,
  })
}

function startCommentOnGroup(store: CommentStore, group: string, text: string) {
  const target = { page: 'current', group, picture: null }
  return store.startComment({ target, spot: null, sizeThen: null, pictureFile: null, text })
}

async function readComment(store: CommentStore, id: string): Promise<StoredComment> {
  const { comments } = await store.readComments()
  return comments.find((comment) => comment.id === id) as StoredComment
}

describe('listing comments', () => {
  it('prints each comment waiting on an agent with its id, picture now and then, spot and messages', async () => {
    const { appFolder, store } = makeApp()
    const comment = await startCommentOnPicture(appFolder, store)

    const { exitCode, output } = await run(appFolder)

    expect(exitCode).toBe(0)
    expect(output).toContain(`${comment.id}@1  on the picture Current › Settings › Password set`)
    expect(output).toContain('Now:  screenwall/1_current/1_settings/2_password_set.png')
    expect(output).toContain(`Then: .screenwall/comments/pictures/${comment.copyName}`)
    expect(output).toContain('Spot: x 500, y 1800 in the picture then (1000 × 2000), bottom middle')
    expect(output).toContain('User, just now:\n  Move the button lower.')
    expect(output).toContain('1 comment waits on you.')
  })

  it('records that an agent read them, and leaves out comments waiting on the user', async () => {
    const { appFolder, store } = makeApp()
    const waiting = await startCommentOnPicture(appFolder, store)
    const answered = await startCommentOnGroup(store, 'home', 'Add a title.')
    await store.answerAsAgent(commentToken(answered), 'Added one.', true)

    const { output } = await run(appFolder)

    expect(output).toContain(waiting.id)
    expect(output).not.toContain(answered.id)
    expect(isReadByAgent(await readComment(store, waiting.id))).toBe(true)
  })

  it('lists only the part it’s given, as an address, a picture’s path or a Screenwall address', async () => {
    const { appFolder, store } = makeApp()
    const onSettings = await startCommentOnPicture(appFolder, store)
    const onHome = await startCommentOnGroup(store, 'home', 'Add a title.')
    const pageAddress = `http://localhost:4100/app/current?comment=${onHome.id}`

    const byAddress = await run(appFolder, 'current/settings')
    const byPath = await run(appFolder, 'screenwall/1_current/1_settings/2_password_set.png')
    const byScreenwallAddress = await run(appFolder, pageAddress)

    expect(byAddress.output).toContain(onSettings.id)
    expect(byAddress.output).not.toContain(onHome.id)
    expect(byPath.output).toContain(onSettings.id)
    expect(byScreenwallAddress.output).toContain(onHome.id)
    expect(byScreenwallAddress.output).not.toContain(onSettings.id)
  })

  it('finds the project from a folder inside it', async () => {
    const { appFolder, store } = makeApp()
    const comment = await startCommentOnPicture(appFolder, store)

    const fromSource = await run(path.join(appFolder, 'src'))
    const fromPictures = await run(path.join(appFolder, 'screenwall', '1_current'))

    expect(fromSource.output).toContain(comment.id)
    const fullPicturePath = displayPath(path.join(appFolder, 'screenwall/1_current/1_settings/2_password_set.png'))
    expect(fromSource.output).toContain(`Now:  ${fullPicturePath}`)
    expect(fromPictures.output).toContain(comment.id)
  })

  it('says when a comment’s picture isn’t on the wall', async () => {
    const { appFolder, store } = makeApp()
    await startCommentOnPicture(appFolder, store)
    const settingsFolder = path.join(appFolder, 'screenwall/1_current/1_settings')
    renameSync(path.join(settingsFolder, '2_password_set.png'), path.join(settingsFolder, '2_password_saved.png'))

    const { output } = await run(appFolder)

    expect(output).toContain('Now:  not on the wall, so it was renamed or removed.')
  })
})

describe('comments on sub-pages', () => {
  it('lists a sub-page’s comments by its address or its page’s, naming its page', async () => {
    const appFolder = makeTempFolder({
      'screenwall/1_current/2_home/1_empty.png': pngHeader(1000, 2000),
      'screenwall/9_references/1_opal/1_setup/1_welcome.png': pngHeader(1000, 2000),
    })
    tempFolders.push(appFolder)
    const store = createCommentStore(appFolder)
    const comment = await store.startComment({
      target: { page: 'references/opal', group: 'setup', picture: 'welcome' },
      spot: { across: 0.5, down: 0.5 },
      sizeThen: { width: 1000, height: 2000 },
      pictureFile: path.join(appFolder, 'screenwall/9_references/1_opal/1_setup/1_welcome.png'),
      text: 'Their welcome is shorter.',
    })

    const onSubPage = await run(appFolder, 'references/opal')
    const onPage = await run(appFolder, 'references')
    const onOtherPage = await run(appFolder, 'current')

    expect(onSubPage.output).toContain(`${comment.id}@1  on the picture References › Opal › Setup › Welcome`)
    expect(onSubPage.output).toContain('Now:  screenwall/9_references/1_opal/1_setup/1_welcome.png')
    expect(onPage.output).toContain('1 comment on references waits on you.')
    expect(onOtherPage.output).toContain('No comments on current wait on you.')
  })
})

describe('answering comments', () => {
  it('marks a comment ready for review, which takes it off the list', async () => {
    const { appFolder, store } = makeApp()
    const comment = await startCommentOnPicture(appFolder, store)

    const answer = await run(appFolder, 'ready', commentToken(comment), 'Moved', 'it', 'lower.')
    const listAfter = await run(appFolder)

    expect(answer.exitCode).toBe(0)
    expect(answer.output).toBe(`Marked it ready for review. ${comment.id}@2 now waits on the user.`)
    const answered = await readComment(store, comment.id)
    expect(commentStatusOf(answered)).toBe('ready-for-review')
    expect(answered.messages[1].text).toBe('Moved it lower.')
    expect(listAfter.output).toContain('No comments wait on you.')
  })

  it('refuses an answer to a comment that changed since it was listed, and shows what’s new', async () => {
    const { appFolder, store } = makeApp()
    const comment = await startCommentOnPicture(appFolder, store)
    await run(appFolder)
    await waitForTheClockToTick()
    await store.addMessageFromYou(comment.id, 'And make it red.')

    const answer = await run(appFolder, 'ready', commentToken(comment), 'Moved it lower.')

    expect(answer.exitCode).toBe(1)
    expect(answer.errors).toContain(`${comment.id} changed since you read it, so your answer wasn’t saved.`)
    expect(answer.errors).toContain('User, just now, new:\n  And make it red.')
    expect(answer.errors).toContain(`Answer it again with its new id, ${comment.id}@2.`)
    expect((await readComment(store, comment.id)).messages).toHaveLength(2)
  })

  it('answers with a question, which leaves the comment with the user', async () => {
    const { appFolder, store } = makeApp()
    const comment = await startCommentOnGroup(store, 'settings', 'Make it clearer.')

    const answer = await run(appFolder, 'reply', commentToken(comment), 'Clearer how: the labels or the order?')

    expect(answer.exitCode).toBe(0)
    expect(commentStatusOf(await readComment(store, comment.id))).toBe('question')
  })
})

describe('moving comments', () => {
  it('moves the comments on a renamed picture, and says when the new one isn’t drawn yet', async () => {
    const { appFolder, store } = makeApp()
    const comment = await startCommentOnPicture(appFolder, store)

    const move = await run(appFolder, 'move', 'current/settings/password_set', 'current/settings/password_saved')

    expect(move.output).toContain('Moved 1 comment from current/settings/password_set to')
    expect(move.output).toContain('Not on the wall yet')
    expect((await readComment(store, comment.id)).target.picture).toBe('password_saved')
  })
})
