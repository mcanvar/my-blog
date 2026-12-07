import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import { LOCALES } from '../types'
import { localizedEntry, publicEntry, TRAIL_ITEM_STATUSES, type TrailItem } from './item'

const items = buildFixtureTrail(defaultSettings)
const photo = items.find((i) => i.entry.source === 'google-photos' && i.status === 'APPROVED')!
const post = items.find((i) => i.entry.source === 'bluesky' && i.status === 'APPROVED')!

describe('trail item', () => {
  it('is public only when APPROVED and meant for that trail', () => {
    for (const status of TRAIL_ITEM_STATUSES) {
      for (const locale of LOCALES) {
        const item: TrailItem = { ...post, status, locales: ['tr'] }
        const visible = status === 'APPROVED' && locale === 'tr'
        expect(publicEntry(item, locale), `${status} ${locale}`).toEqual(
          visible ? post.entry : null
        )
      }
    }
  })

  it('shows a photo only with the words of the trail it is on', () => {
    const tr = publicEntry(photo, 'tr')
    const en = publicEntry(photo, 'en')
    expect(tr).toEqual(localizedEntry(photo, 'tr'))
    expect(en).toEqual(localizedEntry(photo, 'en'))
    expect(en?.lang).toBe('en')
    if (en?.source !== 'google-photos') throw new Error('Not a photo')
    expect(en.payload.title).toBe(photo.captions?.en?.title)
    expect(en.payload.photos.map((p) => p.alt)).toEqual(photo.captions?.en?.alts)

    const trOnly = { ...photo, captions: { tr: photo.captions!.tr! } }
    expect(publicEntry(trOnly, 'en')).toBeNull()
    // The admin still sees it, as stored.
    expect(localizedEntry(trOnly, 'en')).toBe(photo.entry)
  })
})
