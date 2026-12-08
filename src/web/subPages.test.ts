import { describe, expect, it } from 'vitest'
import type { Group, Page, Picture } from './api.ts'
import { findPlaceOfAddress } from './subPages.ts'

const welcome = picture('welcome')
const setup = group('setup', [welcome])
const opal = page('references/opal', { parentSlug: 'references', groups: [setup] })
const brick = page('references/brick', { parentSlug: 'references' })
// A loose picture that differs from the Opal sub-page only in case, and a group that does from Brick.
const references = page('references', {
  groups: [group('Brick', [picture('home')])],
  loosePictures: [picture('Opal')],
  subPageSlugs: [opal.slug, brick.slug],
})
const current = page('current', { groups: [group('settings', [picture('password_set')])] })
const pages = [current, references, opal, brick]

describe('findPlaceOfAddress', () => {
  it('opens a sub-page by its page’s address part and its own', () => {
    const place = findPlaceOfAddress(pages, 'references', ['opal'])

    expect(place).toEqual({ page: opal, groupSlug: null, pictureSlug: null })
    expect(findPlaceOfAddress(pages, 'References', ['brick']).page).toBe(brick)
  })

  it('opens a picture on a sub-page large', () => {
    const place = findPlaceOfAddress(pages, 'references', ['opal', 'setup', 'welcome'])

    expect(place).toEqual({ page: opal, groupSlug: 'setup', pictureSlug: 'welcome' })
  })

  it('takes a sub-page’s part in any case, unless its page’s own picture or group is named exactly', () => {
    expect(findPlaceOfAddress(pages, 'references', ['OPAL']).page).toBe(opal)
    expect(findPlaceOfAddress(pages, 'references', ['Opal'])).toEqual({
      page: references,
      groupSlug: null,
      pictureSlug: 'Opal',
    })
    expect(findPlaceOfAddress(pages, 'references', ['Brick', 'home'])).toEqual({
      page: references,
      groupSlug: 'Brick',
      pictureSlug: 'home',
    })
  })

  it('opens pictures on a page without sub-pages as before', () => {
    expect(findPlaceOfAddress(pages, 'current', ['settings', 'password_set'])).toEqual({
      page: current,
      groupSlug: 'settings',
      pictureSlug: 'password_set',
    })
    expect(findPlaceOfAddress(pages, 'current', ['welcome']).pictureSlug).toBe('welcome')
  })

  it('opens the first page without a page part, and nothing for a page that isn’t there', () => {
    expect(findPlaceOfAddress(pages, null, []).page).toBe(current)
    expect(findPlaceOfAddress(pages, 'opal', []).page).toBeNull()
    expect(findPlaceOfAddress(pages, 'references/opal', []).page).toBeNull()
  })
})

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
