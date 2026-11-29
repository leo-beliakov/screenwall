import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readPicturesFolder } from './readFolder.ts'
import type { Page } from './readFolder.ts'

// The example project in examples/demo exercises every folder rule; this pins down what Screenwall makes of it.
const DEMO_PICTURES_FOLDER = path.join(import.meta.dirname, '..', '..', 'examples', 'demo', 'screenwall')

function describePage(page: Page) {
  return {
    label: page.label,
    slug: page.slug,
    hasNote: page.note !== null,
    groups: page.groups.map((group) => ({
      label: group.label,
      hasNote: group.note !== null,
      pictures: group.pictures.map((picture) => picture.label),
    })),
    loosePictures: page.loosePictures.map((picture) => picture.label),
    skippedPictureCount: page.skippedPictureCount,
  }
}

describe('the example project', () => {
  it('reads pages, groups, notes, loose pictures and skipped pictures as the guide describes', async () => {
    const pages = await readPicturesFolder(DEMO_PICTURES_FOLDER)

    expect(pages.map(describePage)).toEqual([
      {
        label: 'Current',
        slug: 'current',
        hasNote: true,
        groups: [
          {
            label: 'Onboarding',
            hasNote: false,
            pictures: ['Welcome', 'Permissions', 'Device owner', 'Choose which apps and websites to block during work hours'],
          },
          {
            label: 'Home',
            hasNote: true,
            pictures: ['No schedules', 'Work blocking', 'On a break', 'Wi-fi off', 'Break ending soon', 'Blocked app opened'],
          },
          { label: 'Settings', hasNote: false, pictures: ['No password', 'Password set', 'Remove app dialog'] },
          { label: 'Widgets', hasNote: false, pictures: [] },
          { label: 'About', hasNote: false, pictures: ['About'] },
          { label: '2-step check', hasNote: false, pictures: ['Enter code'] },
        ],
        loosePictures: ['Overview'],
        skippedPictureCount: 3,
      },
      {
        label: 'NFC unlock',
        slug: 'NFC_unlock',
        hasNote: true,
        groups: [
          { label: 'Option A', hasNote: false, pictures: ['Tap the tag', 'Unlocked'] },
          { label: 'Option B', hasNote: true, pictures: ['Big button'] },
        ],
        loosePictures: [],
        skippedPictureCount: 0,
      },
      {
        label: 'Mac',
        slug: 'mac',
        hasNote: false,
        groups: [{ label: 'Main window', hasNote: false, pictures: ['Blocked apps', 'Schedule editor'] }],
        loosePictures: [],
        skippedPictureCount: 0,
      },
      { label: 'Ideas', slug: 'ideas', hasNote: false, groups: [], loosePictures: [], skippedPictureCount: 0 },
      {
        label: 'Unsorted',
        slug: 'unsorted',
        hasNote: false,
        groups: [],
        loosePictures: ['Lock screen', 'Widget'],
        skippedPictureCount: 0,
      },
    ])
  })

  it('reads the size of every kind of picture file', async () => {
    const pages = await readPicturesFolder(DEMO_PICTURES_FOLDER)
    const allPictures = pages.flatMap((page) => [...page.groups.flatMap((group) => group.pictures), ...page.loosePictures])
    const sizeOf = (fileName: string) => {
      const picture = allPictures.find((candidate) => candidate.fileName === fileName)
      return [picture?.width, picture?.height]
    }

    expect(sizeOf('2_password_set.png')).toEqual([1080, 2400])
    expect(sizeOf('1_enter_code.PNG')).toEqual([1080, 2400])
    expect(sizeOf('3_remove_app_dialog.webp')).toEqual([960, 600])
    expect(sizeOf('1_about.jpg')).toEqual([1080, 2400])
    expect(sizeOf('1_big_button.gif')).toEqual([1080, 2400])
    expect(sizeOf('1_blocked_apps.png')).toEqual([2560, 1600])
  })
})
