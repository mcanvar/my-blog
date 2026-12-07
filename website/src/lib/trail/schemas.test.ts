import { describe, expect, it, vi } from 'vitest'
import { buildFixtureTrail, trailItemsFor } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import type { BlueskyEntry, ExternalEntry, PhotosEntry } from './entry'
import { externalEntrySchema, parseExternalEntries } from './schemas'

const items = buildFixtureTrail(defaultSettings)
/** Every fixture entry as stored, and as each trail (and the admin) sees it. */
const fixtures = [
  ...items.map((item) => item.entry),
  ...trailItemsFor(items, 'tr').map((item) => item.entry),
  ...trailItemsFor(items, 'en').map((item) => item.entry),
]
const bluesky = fixtures.find(
  (e): e is BlueskyEntry => e.source === 'bluesky' && e.payload.facets.length > 0
)!

/** A deep copy with one change applied. */
function variant<E extends ExternalEntry>(entry: E, change: (copy: E) => void): E {
  const copy = structuredClone(entry)
  change(copy)
  return copy
}

const fails = (entry: unknown) => expect(externalEntrySchema.safeParse(entry).success).toBe(false)

describe('external entry schema', () => {
  it('accepts every fixture entry unchanged', () => {
    for (const entry of fixtures) {
      const result = externalEntrySchema.safeParse(entry)
      expect(result.error?.issues ?? [], entry.id).toEqual([])
      expect(result.data).toEqual(entry)
    }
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
