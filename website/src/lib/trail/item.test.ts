import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import { LOCALES } from '../types'
import { withCopies } from './copies'
import type { ExternalEntry } from './entry'
import {
  captionsFor,
  localizedEntry,
  publicEntry,
  TRAIL_ITEM_STATUSES,
  unreadableContent,
  type TrailItem,
} from './item'
import { externalEntrySchema } from './schemas'

const items = buildFixtureTrail(defaultSettings)
const photo = items.find((i) => i.entry.source === 'google-photos' && i.status === 'APPROVED')!
const post = items.find((i) => i.entry.source === 'bluesky' && i.status === 'APPROVED')!
const review = items.find((i) => i.entry.source === 'google-maps' && i.status === 'APPROVED')!
const short = items.find((i) => i.entry.source === 'youtube' && i.status === 'APPROVED')!

/** The item with its payload replaced, as a half-written row would store it. */
function withPayload(item: TrailItem, payload: unknown): TrailItem {
  return { ...item, entry: { ...item.entry, payload } as ExternalEntry }
}
/** Photo payloads the code cannot walk: no photos, or photos that are not a list. */
const brokenPhotoPayloads: unknown[] = [
  {},
  { title: 'Başlık', place: null },
  { photos: null },
  { photos: 'photo.webp' },
  { photos: { 0: { src: '/media/a.webp' } } },
  { photos: 3 },
  null,
  'text',
]
const photosOf = (payload: unknown) =>
  payload && typeof payload === 'object' ? (payload as { photos?: unknown }).photos : undefined
/** Captions as they might be stored by a bad writer. */
const brokenCaptions = [null, 'text', 42, ['tr'], { tr: 'text' }, { tr: null }, { tr: [] }]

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

  it('says what is missing from content it cannot walk, in the owner’s words', () => {
    for (const item of items) expect(unreadableContent(item.entry), item.id).toBeNull()
    for (const payload of brokenPhotoPayloads) {
      expect(unreadableContent(withPayload(photo, payload).entry)).toBe(
        payload && typeof payload === 'object'
          ? 'its list of photos is missing'
          : 'its content is missing'
      )
    }
    expect(unreadableContent(withPayload(review, { rating: 5 }).entry)).toBe(
      'its list of photos is missing'
    )
    expect(unreadableContent(withPayload(post, { text: 'x', images: 'no' }).entry)).toBe(
      'its list of images is missing'
    )
    for (const payload of [null, undefined, 'text', 42, ['a']]) {
      expect(unreadableContent(withPayload(short, payload).entry)).toBe('its content is missing')
    }
    // A Short's card counts and walks nothing in its payload.
    expect(unreadableContent(withPayload(short, {}).entry)).toBeNull()
  })

  it('never throws on a photo whose photos cannot be walked, and never shows it', () => {
    for (const payload of brokenPhotoPayloads) {
      const broken = withPayload(photo, payload)
      for (const locale of LOCALES) {
        const entry = localizedEntry(broken, locale)
        if (entry.source !== 'google-photos') throw new Error('Not a photo')
        // That trail's words still replace the stored ones; the photos stay as they were.
        expect(entry.payload.title).toBe(photo.captions![locale]!.title)
        expect(entry.payload.photos).toBe(photosOf(payload))
        expect(publicEntry(broken, locale), JSON.stringify(payload)).toBeNull()
      }
    }
  })

  it('never throws on captions that are not an object, and shows no photo without them', () => {
    for (const captions of brokenCaptions) {
      const broken = { ...photo, captions } as unknown as TrailItem
      for (const locale of LOCALES) {
        expect(captionsFor(broken, locale), JSON.stringify(captions)).toBeNull()
        expect(localizedEntry(broken, locale)).toBe(photo.entry)
        expect(publicEntry(broken, locale)).toBeNull()
      }
    }
    // Readable parts are kept, the rest reads as missing.
    const partial = {
      ...photo,
      captions: { en: { title: 'Ridge', place: 7, alts: ['one', null, 3] } },
    } as unknown as TrailItem
    expect(captionsFor(partial, 'en')).toEqual({
      title: 'Ridge',
      place: null,
      alts: ['one', '', ''],
    })
    expect(captionsFor({ captions: { en: { title: '' } } } as never, 'en')).toEqual({
      title: null,
      place: null,
      alts: [],
    })
  })

  it('shows a Bluesky item only with every image copied, and only the copies', () => {
    const copied = items.find((i) => i.id === 'bluesky:3m7tcopied002')!
    const approved: TrailItem = { ...copied, status: 'APPROVED' }
    const shown = publicEntry(approved, 'tr')
    expect(shown).toEqual(withCopies(approved.entry, approved.copies))
    expect(JSON.stringify(approved.entry)).toMatch(/cdn\.bsky\.app/)
    expect(JSON.stringify(shown)).not.toMatch(/cdn\.bsky\.app|video\.bsky\.app/)
    expect(externalEntrySchema.safeParse(shown).success).toBe(true)

    const [first, ...rest] = Object.keys(approved.copies!)
    const partly = {
      ...approved,
      copies: Object.fromEntries(rest.map((k) => [k, approved.copies![k]!])),
    }
    expect(first).toBeDefined()
    expect(publicEntry(partly, 'tr')).toBeNull()
    expect(publicEntry({ ...approved, copies: undefined }, 'tr')).toBeNull()

    // Every fixture with images at Bluesky and no copies stays off, approved or not.
    for (const item of items.filter((i) => JSON.stringify(i.entry).includes('bsky.app/img'))) {
      if (item.copies) continue
      for (const locale of LOCALES)
        expect(publicEntry({ ...item, status: 'APPROVED' }, locale), item.id).toBeNull()
    }
  })

  it('never throws on an item whose trails are not a list', () => {
    expect(publicEntry({ ...post, locales: 'tr' } as unknown as TrailItem, 'tr')).toBeNull()
    expect(publicEntry({ ...post, locales: undefined } as unknown as TrailItem, 'tr')).toBeNull()
  })
})
