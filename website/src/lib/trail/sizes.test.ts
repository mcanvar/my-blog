import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import {
  CARD_SIZES,
  type BlueskyEntry,
  type CardSize,
  type ExternalEntry,
  type MapsEntry,
  type PhotosEntry,
  type PostEntry,
  type StoredEntry,
  type TrailImage,
  type YouTubeEntry,
} from './entry'
import { cardSizes, defaultCardSize } from './sizes'

const image = (width: number, height: number): TrailImage => ({
  src: '/media/x.webp',
  width,
  height,
  alt: '',
})

function post(cover: boolean): PostEntry {
  return {
    source: 'post',
    id: 'p',
    occurredAt: '2026-01-01T00:00:00.000Z',
    href: '/p',
    post: {
      id: 'p',
      translationKey: 'p',
      locale: 'tr',
      slug: 'p',
      title: 'p',
      description: '',
      tags: [],
      cover: cover ? { key: '/media/c.webp', alt: '' } : null,
      publishedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      readingMinutes: 1,
    },
  }
}

const base = { occurredAt: '2026-01-01T00:00:00Z', href: null, size: '1x1' as CardSize }
const author = { name: 'A', handle: 'a', url: 'https://bsky.app/profile/a', avatar: null }

function bluesky(payload: Partial<BlueskyEntry['payload']>): BlueskyEntry {
  return {
    ...base,
    source: 'bluesky',
    id: 'bluesky:1',
    size: '2x2',
    payload: {
      author,
      text: 'hi',
      facets: [],
      images: [],
      external: null,
      quote: null,
      video: null,
      threadMore: 0,
      stats: { replies: 0, reposts: 0, likes: 0 },
      ...payload,
    },
  }
}

function photos(...shots: TrailImage[]): PhotosEntry {
  return {
    ...base,
    source: 'google-photos',
    id: 'google-photos:1',
    size: '1x2',
    payload: { title: null, place: null, photos: shots, total: shots.length, camera: null },
  }
}

function maps(withPhotos: boolean): MapsEntry {
  return {
    ...base,
    source: 'google-maps',
    id: 'google-maps:1',
    size: '2x2',
    payload: {
      place: { name: 'P', category: null, locality: '' },
      reviewer: { name: 'R', avatar: null, localGuide: false, reviewCount: null },
      rating: 4,
      text: '',
      aspects: [],
      photos: withPhotos ? [image(4, 3)] : [],
      likes: 0,
    },
  }
}

const short: YouTubeEntry = {
  ...base,
  source: 'youtube',
  id: 'youtube:1',
  size: '1x1',
  payload: {
    videoId: 'abcdefghijk',
    kind: 'short',
    title: 'S',
    description: '',
    channel: author,
    thumbnail: image(16, 9),
    frame: image(9, 16),
    durationSeconds: 30,
    stats: { views: 0, likes: 0 },
  },
}

const ordinary: YouTubeEntry = {
  ...short,
  id: 'youtube:2',
  payload: { ...short.payload, kind: 'video', frame: null },
}

const link = {
  url: 'https://mcanvar.dev/x',
  domain: 'mcanvar.dev',
  title: 'X',
  description: '',
  thumb: null,
}

/** The entry with its own size set to the card's default, which leaves the order alone. */
const at = <E extends ExternalEntry>(entry: E, size: CardSize): E => ({ ...entry, size })

describe('cardSizes', () => {
  it('follows the table, default first', () => {
    expect(cardSizes(post(true))).toEqual(['1x2', '2x1', '1x1'])
    expect(cardSizes(post(false))).toEqual(['2x1', '1x1', '1x2'])
    expect(cardSizes(at(bluesky({ images: [image(4, 3)] }), '1x2'))).toEqual(['1x2', '2x1', '2x2'])
    // A video's still frame is sized like an image.
    const video = { still: image(16, 9) }
    expect(cardSizes(at(bluesky({ video }), '1x2'))).toEqual(['1x2', '2x1', '2x2'])
    expect(cardSizes(at(bluesky({ external: link }), '2x1'))).toEqual(['2x1', '1x2'])
    expect(cardSizes(at(bluesky({}), '1x1'))).toEqual(['1x1', '2x1', '1x2'])
    expect(cardSizes(at(short, '2x2'))).toEqual(['2x2', '1x2'])
    // An ordinary video is a 16:9 thumbnail with its title beside or under it.
    expect(cardSizes(at(ordinary, '2x1'))).toEqual(['2x1', '2x2', '1x1', '1x2'])
    expect(cardSizes(at(photos(image(1600, 1000)), '2x1'))).toEqual(['2x1', '1x1', '2x2', '1x2'])
    expect(cardSizes(at(photos(image(1000, 1500)), '1x2'))).toEqual(['1x2', '1x1', '2x2'])
    expect(cardSizes(at(photos(image(1100, 1000)), '1x1'))).toEqual(['1x1', '2x2', '1x2'])
    expect(cardSizes(at(photos(image(4, 3), image(3, 4)), '2x1'))).toEqual(['2x1', '2x2', '1x2'])
    expect(cardSizes(at(maps(true), '1x2'))).toEqual(['1x2', '2x1'])
    expect(cardSizes(at(maps(false), '1x1'))).toEqual(['1x1', '1x2', '2x1'])
  })

  it('gives a new item its card’s default, whatever size it holds', () => {
    expect(defaultCardSize(bluesky({}))).toBe('1x1')
    expect(defaultCardSize(bluesky({ external: link }))).toBe('2x1')
    expect(defaultCardSize(bluesky({ video: { still: image(9, 16) } }))).toBe('1x2')
    expect(defaultCardSize(at(short, '1x2'))).toBe('2x2')
    expect(defaultCardSize(at(ordinary, '1x1'))).toBe('2x1')
  })

  it('moves the entry’s own size to the front when the card supports it', () => {
    expect(cardSizes(at(short, '1x2'))).toEqual(['1x2', '2x2'])
    expect(cardSizes(at(photos(image(1600, 1000)), '2x2'))).toEqual(['2x2', '2x1', '1x1', '1x2'])
    expect(cardSizes(at(bluesky({ external: link }), '1x2'))).toEqual(['1x2', '2x1'])
    // Not supported: the default order stays.
    expect(cardSizes(at(short, '1x1'))).toEqual(['2x2', '1x2'])
    expect(cardSizes(at(photos(image(1000, 1000)), '2x1'))).toEqual(['1x1', '2x2', '1x2'])
    expect(cardSizes(at(maps(true), '2x2'))).toEqual(['1x2', '2x1'])
  })

  it('always offers the tall cell a phone shows', () => {
    const entries: (StoredEntry | PostEntry)[] = [
      post(true),
      post(false),
      ...buildFixtureTrail(defaultSettings).map((item) => item.entry),
    ]
    for (const entry of entries) {
      const sizes = cardSizes(entry)
      expect(sizes).toContain('1x2')
      expect(new Set(sizes).size).toBe(sizes.length)
    }
    for (const size of CARD_SIZES) {
      for (const entry of [bluesky({}), short, ordinary, photos(image(1, 1)), maps(false)]) {
        expect(cardSizes(at(entry, size))).toContain('1x2')
      }
    }
  })

  it('never throws on a half-written stored payload, and treats a missing list as empty', () => {
    const stored = (entry: ExternalEntry, payload: unknown) =>
      ({ ...entry, payload }) as ExternalEntry
    for (const payload of [{}, null, undefined, 'text', { images: 'x', photos: 3 }]) {
      expect(cardSizes(stored(bluesky({}), payload))).toEqual(['1x1', '2x1', '1x2'])
      expect(cardSizes(stored(at(photos(image(1, 1)), '1x1'), payload))).toEqual([
        '2x1',
        '2x2',
        '1x2',
      ])
      expect(cardSizes(stored(maps(true), payload))).toEqual(['1x1', '1x2', '2x1'])
    }
    const photo = at(photos(image(1, 1)), '1x1')
    expect(cardSizes(stored(photo, { photos: [null] }))).toEqual(['2x1', '2x2', '1x2'])
    expect(cardSizes(stored(photo, { photos: [{ width: 'a' }] }))).toEqual(['1x1', '2x2', '1x2'])
  })
})
