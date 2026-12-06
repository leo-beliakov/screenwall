import { symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readPicturesFolder } from './readFolder.ts'
import type { Page } from './readFolder.ts'
import { makeTempFolder, pngHeader, removeTempFolder, setModifiedTime } from './testFolders.ts'
import type { FolderTree } from './testFolders.ts'

const createdFolders: string[] = []

afterEach(() => {
  createdFolders.splice(0).forEach(removeTempFolder)
})

function folderWith(tree: FolderTree): string {
  const root = makeTempFolder(tree)
  createdFolders.push(root)
  return root
}

async function readTree(tree: FolderTree): Promise<Page[]> {
  return readPicturesFolder(folderWith(tree))
}

function pageLabels(pages: Page[]): string[] {
  return pages.map((page) => page.label)
}

describe('labels', () => {
  it('turns underscores into spaces, capitalises the first letter and drops the order number', async () => {
    const pages = await readTree({
      '1_current/2_home/1_no_schedules.png': '',
      '2_NFC_unlock/1_option_A/1_tap_the_tag.png': '',
      '3_offline/1_states/wi-fi_off.png': '',
    })

    expect(pageLabels(pages)).toEqual(['Current', 'NFC unlock', 'Offline'])
    expect(pages[0].groups[0].label).toBe('Home')
    expect(pages[0].groups[0].pictures[0].label).toBe('No schedules')
    expect(pages[1].groups[0].label).toBe('Option A')
    expect(pages[2].groups[0].pictures[0].label).toBe('Wi-fi off')
  })

  it('keeps a number that has no underscore after it', async () => {
    const pages = await readTree({ '1_current/2-step_check/1_enter_code.png': '' })

    expect(pages[0].groups[0].label).toBe('2-step check')
  })

  it('drops the file extension from picture labels but not dots in folder names', async () => {
    const pages = await readTree({ 'version_1.5/1_main/v2.0_screen.png': '' })

    expect(pages[0].label).toBe('Version 1.5')
    expect(pages[0].groups[0].pictures[0].label).toBe('V2.0 screen')
  })
})

describe('order', () => {
  it('puts numbered names first, lowest number first, then the rest A to Z', async () => {
    const pages = await readTree({
      'zebra/a/a.png': '',
      '10_ten/a/a.png': '',
      'apple/a/a.png': '',
      '2_two/a/a.png': '',
      '2-step/a/a.png': '',
      '1_one/a/a.png': '',
    })

    expect(pageLabels(pages)).toEqual(['One', 'Two', 'Ten', '2-step', 'Apple', 'Zebra'])
  })

  it('orders groups and pictures by the same rules', async () => {
    const pages = await readTree({
      '1_page/10_last/a.png': '',
      '1_page/2_first/b.png': '',
      '1_page/2_first/10_c.png': '',
      '1_page/2_first/2_a.png': '',
      '1_page/extra/a.png': '',
    })

    const [first, last, extra] = pages[0].groups
    expect([first.label, last.label, extra.label]).toEqual(['First', 'Last', 'Extra'])
    expect(first.pictures.map((picture) => picture.label)).toEqual(['A', 'C', 'B'])
  })
})

describe('notes', () => {
  it('reads a page note and a group note', async () => {
    const pages = await readTree({
      '1_current/note.md': 'The app **as it is**.\n',
      '1_current/1_home/note.md': 'Home states.',
      '1_current/1_home/1_empty.png': '',
      '1_current/2_settings/1_main.png': '',
    })

    expect(pages[0].note).toBe('The app **as it is**.')
    expect(pages[0].groups[0].note).toBe('Home states.')
    expect(pages[0].groups[1].note).toBeNull()
  })

  it('matches the note file without regard to case and ignores empty notes', async () => {
    const pages = await readTree({
      '1_a/NOTE.md': 'Upper case.',
      '1_a/1_g/note.md': '   \n',
    })

    expect(pages[0].note).toBe('Upper case.')
    expect(pages[0].groups[0].note).toBeNull()
  })

  it('does not treat other markdown files as notes', async () => {
    const pages = await readTree({ '1_a/readme.md': 'Not a note.', '1_a/1_g/a.png': '' })

    expect(pages[0].note).toBeNull()
  })
})

describe('picture files', () => {
  it('counts PNG, JPEG, WebP and GIF files whatever the case of the extension', async () => {
    const pages = await readTree({
      '1_p/1_g/a.PNG': '',
      '1_p/1_g/b.JpEg': '',
      '1_p/1_g/c.jpg': '',
      '1_p/1_g/d.webp': '',
      '1_p/1_g/e.gif': '',
    })

    expect(pages[0].groups[0].pictures.map((picture) => picture.fileName)).toEqual([
      'a.PNG',
      'b.JpEg',
      'c.jpg',
      'd.webp',
      'e.gif',
    ])
  })

  it('ignores other files and anything whose name starts with a dot', async () => {
    const pages = await readTree({
      '1_p/1_g/shown.png': '',
      '1_p/1_g/notes.txt': '',
      '1_p/1_g/icon.svg': '',
      '1_p/1_g/.hidden.png': '',
      '1_p/.hidden_group/a.png': '',
      '.hidden_page/1_g/a.png': '',
      '.DS_Store': '',
    })

    expect(pageLabels(pages)).toEqual(['P'])
    expect(pages[0].groups.map((group) => group.label)).toEqual(['G'])
    expect(pages[0].groups[0].pictures.map((picture) => picture.fileName)).toEqual(['shown.png'])
  })

  it('gives each picture its path from the pictures folder, its size and a version', async () => {
    const pages = await readTree({ '1_current/3_settings/2_password_set.png': pngHeader(1080, 2400) })

    expect(pages[0].groups[0].pictures[0]).toMatchObject({
      fileName: '2_password_set.png',
      slug: 'password_set',
      label: 'Password set',
      path: '1_current/3_settings/2_password_set.png',
      width: 1080,
      height: 2400,
    })
  })

  it('changes the version when the file changes', async () => {
    const root = folderWith({ '1_p/1_g/a.png': pngHeader(10, 10) })
    const before = (await readPicturesFolder(root))[0].groups[0].pictures[0]

    writeFileSync(path.join(root, '1_p/1_g/a.png'), pngHeader(20, 10))
    setModifiedTime(path.join(root, '1_p/1_g/a.png'), new Date(before.modified + 5_000))
    const after = (await readPicturesFolder(root))[0].groups[0].pictures[0]

    expect(after.version).not.toBe(before.version)
    expect(after.width).toBe(20)
  })

  it('leaves the size empty when the file is not a readable picture', async () => {
    const pages = await readTree({ '1_p/1_g/broken.png': 'not a png' })

    expect(pages[0].groups[0].pictures[0]).toMatchObject({ width: null, height: null })
  })
})

describe('what does not fit', () => {
  it('puts pictures straight inside a page folder in the page’s loose pictures', async () => {
    const pages = await readTree({
      '1_current/overview.png': '',
      '1_current/1_home/1_empty.png': '',
    })

    expect(pages[0].loosePictures.map((picture) => picture.label)).toEqual(['Overview'])
    expect(pages[0].groups[0].pictures.map((picture) => picture.label)).toEqual(['Empty'])
  })

  it('puts pictures straight inside the pictures folder on an Unsorted page, last', async () => {
    const pages = await readTree({
      'b_shot.png': '',
      'a_shot.png': '',
      '1_current/1_home/1_empty.png': '',
      'zebra/1_g/a.png': '',
    })

    expect(pageLabels(pages)).toEqual(['Current', 'Zebra', 'Unsorted'])
    const unsorted = pages[2]
    expect(unsorted).toMatchObject({ isUnsorted: true, slug: 'unsorted', folderName: null, groups: [] })
    expect(unsorted.loosePictures.map((picture) => picture.label)).toEqual(['A shot', 'B shot'])
  })

  it('shows only the Unsorted page when the pictures folder has no folders', async () => {
    const pages = await readTree({ 'one.png': '', 'two.jpg': '' })

    expect(pageLabels(pages)).toEqual(['Unsorted'])
    expect(pages[0].loosePictures).toHaveLength(2)
  })

  it('counts pictures in folders inside a group as skipped, at any depth', async () => {
    const pages = await readTree({
      '1_settings/1_main/1_a.png': '',
      '1_settings/1_main/old/1_a.png': '',
      '1_settings/1_main/old/2_a.png': '',
      '1_settings/1_main/old/older/1_a.gif': '',
      '1_settings/1_main/old/notes.txt': '',
      '1_settings/1_main/old/.hidden.png': '',
      '1_settings/1_main/.cache/1_a.png': '',
      '1_settings/2_other/1_a.png': '',
      '1_settings/2_other/drafts/1_a.png': '',
      '2_home/1_main/1_a.png': '',
    })

    expect(pages[0]).toMatchObject({ skippedPictureCount: 4, skippedCountStoppedEarly: false })
    expect(pages[0].groups[0].pictures).toHaveLength(1)
    expect(pages[1]).toMatchObject({ skippedPictureCount: 0, skippedCountStoppedEarly: false })
  })

  it('stops counting skipped pictures after a fixed number of files and says so', async () => {
    const tree: FolderTree = { '1_p/1_g/a.png': '' }
    for (let index = 0; index < 30; index++) tree[`1_p/1_g/deep/${index}.png`] = ''
    const root = folderWith(tree)

    const pages = await readPicturesFolder(root, { skippedCountFileLimit: 10 })

    expect(pages[0]).toMatchObject({ skippedPictureCount: 10, skippedCountStoppedEarly: true })
  })

  it('shows empty folders as an empty page or an empty group', async () => {
    const pages = await readTree({
      '1_current/1_home/1_a.png': '',
      '1_current/2_widgets/': '',
      '2_ideas/': '',
    })

    expect(pages[0].groups[1]).toMatchObject({ label: 'Widgets', pictures: [] })
    expect(pages[1]).toMatchObject({ label: 'Ideas', groups: [], loosePictures: [], newestPictureTime: null })
  })

  it('reads an empty pictures folder as no pages', async () => {
    expect(await readTree({})).toEqual([])
  })
})

describe('sub-pages', () => {
  it('reads a folder that holds only folders as a sub-page, listed right after its page', async () => {
    const pages = await readTree({
      '1_current/1_home/1_a.png': '',
      '9_references/note.md': 'Other apps',
      '9_references/1_app_one/note.md': 'The first app',
      '9_references/1_app_one/1_setup/1_welcome.png': '',
      '9_references/1_app_one/2_blocked/1_blocked.png': '',
      '9_references/2_app_two/1_main/1_home.png': '',
    })

    expect(pages.map((page) => [page.slug, page.label, page.parentSlug])).toEqual([
      ['current', 'Current', null],
      ['references', 'References', null],
      ['references/app_one', 'App one', 'references'],
      ['references/app_two', 'App two', 'references'],
    ])
    expect(pages[0].subPageSlugs).toEqual([])
    expect(pages[1]).toMatchObject({ note: 'Other apps', groups: [], loosePictures: [], skippedPictureCount: 0 })
    expect(pages[1].subPageSlugs).toEqual(['references/app_one', 'references/app_two'])
    expect(pages[2].note).toBe('The first app')
    expect(pages[2].groups.map((group) => group.label)).toEqual(['Setup', 'Blocked'])
    expect(pages[2].groups[0].pictures[0].path).toBe('9_references/1_app_one/1_setup/1_welcome.png')
  })

  it('keeps a folder that holds pictures as a group, even with folders inside it', async () => {
    const pages = await readTree({
      '1_settings/1_main/1_a.png': '',
      '1_settings/1_main/old/1_a.png': '',
    })

    expect(pages).toHaveLength(1)
    expect(pages[0]).toMatchObject({ subPageSlugs: [], skippedPictureCount: 1 })
    expect(pages[0].groups.map((group) => group.label)).toEqual(['Main'])
  })

  it('does not nest sub-pages: inside one, every folder is a group', async () => {
    const pages = await readTree({ '1_page/1_sub/1_group/1_inner/1_a.png': '' })

    expect(pages.map((page) => page.slug)).toEqual(['page', 'page/sub'])
    expect(pages[1].groups).toMatchObject([{ label: 'Group', pictures: [] }])
    expect(pages[1].skippedPictureCount).toBe(1)
  })

  it('shows a page’s own groups and loose pictures beside its sub-pages', async () => {
    const pages = await readTree({
      '1_page/overview.png': '',
      '1_page/1_intro/1_a.png': '',
      '1_page/2_sub/1_group/1_a.png': '',
    })

    expect(pages[0].groups.map((group) => group.label)).toEqual(['Intro'])
    expect(pages[0].loosePictures.map((picture) => picture.label)).toEqual(['Overview'])
    expect(pages[0].subPageSlugs).toEqual(['page/sub'])
  })

  it('reads a folder of empty folders as a sub-page with empty groups', async () => {
    const pages = await readTree({ '1_page/1_sub/1_group/': '' })

    expect(pages.map((page) => page.slug)).toEqual(['page', 'page/sub'])
    expect(pages[1].groups).toMatchObject([{ label: 'Group', pictures: [] }])
  })

  it('gives sub-pages address parts no group or loose picture on their page shares', async () => {
    const pages = await readTree({
      '1_page/1_app/1_group/1_a.png': '',
      '1_page/2_app/1_a.png': '',
      '1_page/app.png': '',
    })

    expect(pages[0].subPageSlugs).toEqual(['page/app'])
    expect(pages[0].groups.map((group) => group.slug)).toEqual(['app-2'])
    expect(pages[0].loosePictures.map((picture) => picture.slug)).toEqual(['app-2'])
  })

  it('counts the newest picture of a page’s sub-pages as the page’s own', async () => {
    const root = folderWith({
      '1_page/1_group/old.png': '',
      '1_page/2_sub/1_group/new.png': '',
    })
    setModifiedTime(path.join(root, '1_page/1_group/old.png'), new Date('2026-11-01T10:00:00Z'))
    setModifiedTime(path.join(root, '1_page/2_sub/1_group/new.png'), new Date('2026-12-06T09:00:00Z'))

    const pages = await readPicturesFolder(root)

    expect(pages[0].newestPictureTime).toBe(Date.parse('2026-12-06T09:00:00Z'))
    expect(pages[1].newestPictureTime).toBe(Date.parse('2026-12-06T09:00:00Z'))
  })
})

describe('newest time', () => {
  it('is the time of the newest picture file on each page, ignoring notes and skipped pictures', async () => {
    const root = folderWith({
      '1_a/1_g/old.png': '',
      '1_a/1_g/new.png': '',
      '1_a/loose.png': '',
      '1_a/1_g/deeper/newest_but_skipped.png': '',
      '1_a/note.md': 'Note',
      '2_b/1_g/only.png': '',
    })
    setModifiedTime(path.join(root, '1_a/1_g/old.png'), new Date('2026-11-01T10:00:00Z'))
    setModifiedTime(path.join(root, '1_a/1_g/new.png'), new Date('2026-11-28T18:40:00Z'))
    setModifiedTime(path.join(root, '1_a/loose.png'), new Date('2026-11-20T09:00:00Z'))
    setModifiedTime(path.join(root, '1_a/1_g/deeper/newest_but_skipped.png'), new Date('2026-11-29T09:00:00Z'))
    setModifiedTime(path.join(root, '1_a/note.md'), new Date('2026-11-29T09:00:00Z'))
    setModifiedTime(path.join(root, '2_b/1_g/only.png'), new Date('2026-10-05T12:00:00Z'))

    const pages = await readPicturesFolder(root)

    expect(pages[0].newestPictureTime).toBe(Date.parse('2026-11-28T18:40:00Z'))
    expect(pages[1].newestPictureTime).toBe(Date.parse('2026-10-05T12:00:00Z'))
  })
})

describe('addresses', () => {
  it('uses names without order numbers and gives repeats "-2"', async () => {
    const pages = await readTree({
      '1_current/1_home/1_a.png': '',
      '2_current/1_home/1_a.png': '',
      '2_current/2_home/1_a.png': '',
      '2_current/2_home/2_a.gif': '',
    })

    expect(pages.map((page) => page.slug)).toEqual(['current', 'current-2'])
    expect(pages[1].groups.map((group) => group.slug)).toEqual(['home', 'home-2'])
    expect(pages[1].groups[1].pictures.map((picture) => picture.slug)).toEqual(['a', 'a-2'])
  })

  it('keeps the case of names', async () => {
    const pages = await readTree({ '2_NFC_unlock/1_option_A/1_tap.png': '' })

    expect(pages[0].slug).toBe('NFC_unlock')
    expect(pages[0].groups[0].slug).toBe('option_A')
  })
})

describe('links', () => {
  it('follows links that stay inside the pictures folder and ignores links that lead outside', async () => {
    const outside = folderWith({ 'secret.png': '', 'pages/1_g/a.png': '' })
    const root = folderWith({ '1_p/1_g/real.png': '' })
    symlinkSync(path.join(root, '1_p/1_g/real.png'), path.join(root, '1_p/1_g/inside_link.png'))
    symlinkSync(path.join(outside, 'secret.png'), path.join(root, '1_p/1_g/outside_link.png'))
    symlinkSync(path.join(outside, 'pages'), path.join(root, '2_outside_page'))

    const pages = await readPicturesFolder(root)

    expect(pageLabels(pages)).toEqual(['P'])
    expect(pages[0].groups[0].pictures.map((picture) => picture.fileName)).toEqual(['inside_link.png', 'real.png'])
  })

  it('reads a pictures folder that is itself a link', async () => {
    const real = folderWith({ '1_p/1_g/a.png': '' })
    const parent = folderWith({})
    symlinkSync(real, path.join(parent, 'screenwall'))

    const pages = await readPicturesFolder(path.join(parent, 'screenwall'))

    expect(pages[0].groups[0].pictures[0].path).toBe('1_p/1_g/a.png')
  })
})
