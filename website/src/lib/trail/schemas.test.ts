import { describe, expect, it, vi } from 'vitest'
import { buildFixtureTrail, trailItemsFor } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import { at, OTHER } from '../../test/bluesky'
import { LOCALES } from '../types'
import { withCopies } from './copies'
import type { BlueskyEntry, ExternalEntry, PhotosEntry, StoredBlueskyEntry } from './entry'
import { localizedEntry } from './item'
import { externalEntrySchema, parseExternalEntries, storedEntrySchema } from './schemas'

const items = buildFixtureTrail(defaultSettings)
/** Every fixture entry as stored, and as each trail (and the admin) sees it. */
const stored = [
  ...items.map((item) => item.entry),
  ...trailItemsFor(items, 'tr').map((item) => item.entry),
  ...trailItemsFor(items, 'en').map((item) => item.entry),
]
/** The same with the copies of their images: what a visitor could be shown. */
const fixtures = items
  .flatMap((item) =>
    [item.entry, ...LOCALES.map((locale) => localizedEntry(item, locale))].map((entry) =>
      withCopies(entry, item.copies)
    )
  )
  .filter((entry) => entry !== null)
const bluesky = fixtures.find(
  (e): e is BlueskyEntry => e.source === 'bluesky' && e.payload.facets.length > 0
)!
/** A stored Bluesky entry whose images are still at Bluesky. */
const remote = stored.find(
  (e): e is StoredBlueskyEntry => e.source === 'bluesky' && e.payload.video !== null
)!

/** A deep copy with one change applied. */
function variant<E extends ExternalEntry | StoredBlueskyEntry>(
  entry: E,
  change: (copy: E) => void
): E {
  const copy = structuredClone(entry)
  change(copy)
  return copy
}

const fails = (entry: unknown) => expect(externalEntrySchema.safeParse(entry).success).toBe(false)
const storable = (entry: unknown) => storedEntrySchema.safeParse(entry).success

const youtube = stored.find((e) => e.id === 'youtube:shortRemote')!

describe('YouTube entries', () => {
  const change = (fields: Record<string, unknown>) =>
    ({ ...youtube, payload: { ...youtube.payload, ...fields } }) as unknown

  it('may be stored with YouTube’s images of the video, but never shown with them', () => {
    expect(storable(youtube)).toBe(true)
    fails(youtube)
  })

  it('need the picture their card draws', () => {
    expect(storable(change({ frame: null }))).toBe(true)
    expect(storable(change({ frame: null, thumbnail: null }))).toBe(false)
    expect(storable(change({ kind: 'video', thumbnail: null }))).toBe(false)
  })

  it('hold only images of their own video, of the shape of their place', () => {
    const other = 'https://i.ytimg.com/vi/otherotherx/oardefault.jpg'
    expect(storable(change({ frame: { src: other, alt: '' } }))).toBe(false)
    const swapped = { src: 'https://i.ytimg.com/vi/shortRemote/oardefault.jpg', alt: '' }
    expect(storable(change({ thumbnail: swapped }))).toBe(false)
    expect(storable(change({ kind: 'clip' }))).toBe(false)
    expect(storable(change({ description: 'x'.repeat(301) }))).toBe(false)
  })
})

describe('external entry schema', () => {
  it('accepts every fixture entry unchanged', () => {
    expect(fixtures.length).toBeGreaterThan(items.length)
    for (const entry of fixtures) {
      const result = externalEntrySchema.safeParse(entry)
      expect(result.error?.issues ?? [], entry.id).toEqual([])
      expect(result.data).toEqual(entry)
    }
    for (const entry of stored) {
      const result = storedEntrySchema.safeParse(entry)
      expect(result.error?.issues ?? [], entry.id).toEqual([])
      expect(result.data).toEqual(entry)
    }
  })

  it('takes Bluesky’s images when stored, each only in its own place, and never in public', () => {
    expect(storable(remote)).toBe(true)
    fails(remote)
    const image = { src: at.image('a'), alt: 'A', width: 4000, height: 3000 }
    const shapes = [
      variant(remote, (e) => (e.payload.images = [image])),
      variant(remote, (e) => (e.payload.images = [{ src: at.image('a'), alt: '' }])),
      variant(remote, (e) => (e.payload.author.avatar = at.avatar('b', OTHER))),
      variant(remote, (e) => {
        e.payload.video = null
        e.payload.external = {
          url: 'https://example.com/',
          domain: 'example.com',
          title: '',
          description: '',
          thumb: { src: at.thumb('c'), alt: '' },
        }
      }),
    ]
    for (const entry of shapes) {
      expect(storable(entry), JSON.stringify(entry.payload)).toBe(true)
      fails(entry)
    }
    // An address of another shape, in the wrong place, or of another host.
    for (const change of [
      (e: StoredBlueskyEntry) => (e.payload.images = [{ ...image, src: at.imageThumb('a') }]),
      (e: StoredBlueskyEntry) => (e.payload.images = [{ ...image, src: at.avatar('a') }]),
      (e: StoredBlueskyEntry) => (e.payload.author.avatar = at.image('a')),
      (e: StoredBlueskyEntry) => (e.payload.video = { still: { ...image, src: at.image('a') } }),
      (e: StoredBlueskyEntry) => (e.payload.video = { still: { ...image, src: at.playlist('a') } }),
      (e: StoredBlueskyEntry) =>
        (e.payload.images = [{ ...image, src: 'https://cdn.bsky.app.example.com/img/a.jpg' }]),
      (e: StoredBlueskyEntry) => (e.payload.images = [{ ...image, src: `${at.image('a')}@jpeg` }]),
    ]) {
      expect(storable(variant(remote, change)), change.toString()).toBe(false)
    }
  })

  it('needs the size of an image on the site, not of one at Bluesky', () => {
    const still = remote.payload.video!.still
    const { width: _w, height: _h, ...unsized } = still
    expect(storable(variant(remote, (e) => (e.payload.video = { still: unsized })))).toBe(true)
    const onSite = { ...unsized, src: '/media/trail/bluesky/2026/a-rs-1080x1920.webp' }
    expect(storable(variant(remote, (e) => (e.payload.video = { still: onSite })))).toBe(false)
    expect(
      storable(
        variant(
          remote,
          (e) => (e.payload.video = { still: { ...onSite, width: 1080, height: 1920 } })
        )
      )
    ).toBe(true)
  })

  it('reads a payload stored before videos were read as one without a video', () => {
    const { video: _video, ...payload } = bluesky.payload
    const result = externalEntrySchema.safeParse({ ...bluesky, payload })
    expect(result.data?.payload).toEqual({ ...payload, video: null })
  })

  it('takes https links only', () => {
    fails(variant(bluesky, (e) => (e.href = 'http://bsky.app/profile/a/post/1')))
    fails(variant(bluesky, (e) => (e.href = 'javascript:alert(1)')))
    fails(variant(bluesky, (e) => (e.payload.author.url = 'https://localhost/a')))
  })

  it('takes media paths and inline images only', () => {
    const image = { src: '/media/trail/a-rs-800x600.webp', width: 800, height: 600, alt: 'A' }
    expect(
      externalEntrySchema.safeParse(variant(bluesky, (e) => (e.payload.images = [image]))).success
    ).toBe(true)
    for (const src of [
      'https://cdn.bsky.app/img/a.jpg',
      '/media/../secret',
      '//evil.example/a.png',
      'data:text/html,<script>',
    ]) {
      fails(variant(bluesky, (e) => (e.payload.images = [{ ...image, src }])))
    }
    fails(variant(bluesky, (e) => (e.payload.images = [{ ...image, width: 0 }])))
    fails(variant(bluesky, (e) => (e.payload.images = Array(5).fill(image))))
    fails(variant(bluesky, (e) => (e.payload.author.avatar = 'https://cdn.bsky.app/avatar.jpg')))
  })

  it('checks facets against the text', () => {
    const facet = bluesky.payload.facets[0]!
    fails(variant(bluesky, (e) => (e.payload.facets = [facet, facet])))
    fails(variant(bluesky, (e) => (e.payload.facets = [{ ...facet, end: 10_000 }])))
    fails(variant(bluesky, (e) => (e.payload.facets = [{ ...facet, end: facet.start }])))
  })

  it('knows each source by its own shape', () => {
    fails(variant(bluesky, (e) => (e.id = 'youtube:abc')))
    fails({ ...bluesky, source: 'instagram' })
    fails(variant(bluesky, (e) => ((e as { size: string }).size = '3x1')))
    const review = fixtures.find((e) => e.source === 'google-maps')!
    fails(variant(review, (e) => (e.payload.rating = 6)))
    fails(variant(review, (e) => (e.payload.rating = 4.5)))
    const moment = fixtures.find(
      (e): e is PhotosEntry => e.source === 'google-photos' && e.payload.photos.length > 1
    )!
    fails(variant(moment, (e) => (e.payload.total = 2)))
  })

  it('drops what fails and keeps the rest', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const broken = variant(bluesky, (e) => (e.href = 'http://example.com'))
    expect(parseExternalEntries([fixtures[0], broken, null, fixtures[1]])).toEqual([
      fixtures[0],
      fixtures[1],
    ])
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})
