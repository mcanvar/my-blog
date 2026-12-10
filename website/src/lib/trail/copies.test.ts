import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import { at, cid, OTHER, OWNER } from '../../test/bluesky'
import {
  missingCopies,
  readCopies,
  remoteMedia,
  withCopies,
  withCopiesForPreview,
  type MediaCopies,
} from './copies'
import type { StoredBlueskyEntry, StoredBlueskyPayload, StoredEntry } from './entry'
import { externalEntrySchema, storedEntrySchema } from './schemas'
import { blueskyAdapter } from './sources/bluesky'

const author = (avatar: string | null, did = OWNER) => ({
  name: 'Owner Person',
  handle: 'owner.example.com',
  url: `https://bsky.app/profile/${did}`,
  avatar,
})

function entry(payload: Partial<StoredBlueskyPayload>): StoredBlueskyEntry {
  return {
    source: 'bluesky',
    id: 'bluesky:3mtest0000001',
    occurredAt: '2026-11-20T16:40:00.000Z',
    href: `https://bsky.app/profile/${OWNER}/post/3mtest0000001`,
    lang: 'tr',
    size: '1x2',
    payload: {
      author: author(at.avatar('me')),
      text: 'Kaçkarlar’dan iki kare.',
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

const quote = {
  author: author(at.avatar('friend', OTHER), OTHER),
  text: 'A quoted thought.',
  url: `https://bsky.app/profile/${OTHER}/post/3mquoted00001`,
  occurredAt: '2026-11-01T10:00:00.000Z',
}
const withImages = entry({
  images: [
    { src: at.image('a'), alt: 'One', width: 4000, height: 3000 },
    { src: at.image('b'), alt: 'Two' },
  ],
  quote,
})
const withLink = entry({
  external: {
    url: 'https://example.com/a',
    domain: 'example.com',
    title: 'A',
    description: '',
    thumb: { src: at.thumb('t'), alt: '' },
  },
  // The owner quoting himself: one avatar, needed once.
  quote: { ...quote, author: author(at.avatar('me')) },
})
const withVideo = entry({
  video: { still: { src: at.still('v'), alt: 'Riding', width: 1080, height: 1920 } },
})

const key = (name: string, did = OWNER) => `${did}/${cid(name)}`
/** Invented copies, one per blob, each a little different in size. */
function copiesOf(...names: [string, string?][]): MediaCopies {
  return Object.fromEntries(
    names.map(([name, did], i) => [
      key(name, did),
      {
        src: `/media/trail/bluesky/2026/${cid(name)}-rs-${800 + i}x${600 + i}.webp`,
        width: 800 + i,
        height: 600 + i,
      },
    ])
  )
}
const allCopies = copiesOf(['me'], ['a'], ['b'], ['friend', OTHER], ['t'], ['v'])
const REMOTE = /cdn\.bsky\.app|video\.bsky\.app/

describe('the remote images an item needs', () => {
  it('lists each once, in the order the card shows them, with where it is', () => {
    expect(blueskyAdapter.media(withImages.payload)).toEqual([
      { key: key('me'), url: at.avatar('me'), role: 'avatar' },
      { key: key('a'), url: at.image('a'), role: 'image', position: 1 },
      { key: key('b'), url: at.image('b'), role: 'image', position: 2 },
      { key: key('friend', OTHER), url: at.avatar('friend', OTHER), role: 'quote-avatar' },
    ])
    expect(blueskyAdapter.media(withLink.payload)).toEqual([
      { key: key('me'), url: at.avatar('me'), role: 'avatar' },
      { key: key('t'), url: at.thumb('t'), role: 'link-thumb' },
    ])
    expect(blueskyAdapter.media(withVideo.payload)).toEqual([
      { key: key('me'), url: at.avatar('me'), role: 'avatar' },
      { key: key('v'), url: at.still('v'), role: 'video-still' },
    ])
  })

  it('needs nothing for images already on the site, or none at all', () => {
    const onSite = entry({
      author: author(defaultSettings.avatarUrl),
      images: [{ src: '/media/trail/a-rs-800x600.webp', alt: '', width: 800, height: 600 }],
    })
    expect(blueskyAdapter.media(onSite.payload)).toEqual([])
    expect(blueskyAdapter.media(entry({ author: author(null) }).payload)).toEqual([])
    for (const item of buildFixtureTrail(defaultSettings).filter(
      (i) => i.entry.source !== 'bluesky' && i.entry.source !== 'youtube'
    ))
      expect(remoteMedia(item.entry)).toEqual({ media: [], refused: [] })
  })

  it('makes an item with any other address unusable, and says where it is', () => {
    const cases: [Partial<StoredBlueskyPayload>, string][] = [
      [{ author: author('https://example.com/me.png') }, 'author.avatar'],
      [{ images: [{ src: at.imageThumb('a'), alt: '' }] }, 'images.0.src'],
      [{ images: [{ src: 'https://example.com/a.jpg', alt: '' }] }, 'images.0.src'],
      [
        { images: [{ src: defaultSettings.avatarUrl, alt: '', width: 1, height: 1 }] },
        'images.0.src',
      ],
      [{ video: { still: { src: at.playlist('v'), alt: '' } } }, 'video.still.src'],
      [{ quote: { ...quote, author: author(at.image('x'), OTHER) } }, 'quote.author.avatar'],
    ]
    for (const [payload, path] of cases) {
      const broken = entry(payload)
      expect(blueskyAdapter.media(broken.payload), path).toBeNull()
      expect(remoteMedia(broken).refused).toEqual([path])
      expect(missingCopies(broken, allCopies)).toBeNull()
      expect(withCopies(broken, allCopies)).toBeNull()
    }
  })
})

describe('an item with its copies', () => {
  it('is public with every image replaced by its copy, at the copy’s size', () => {
    for (const stored of [withImages, withLink, withVideo]) {
      const shown = withCopies(stored, allCopies)
      expect(shown, stored.id).not.toBeNull()
      expect(JSON.stringify(shown)).not.toMatch(REMOTE)
      const parsed = externalEntrySchema.safeParse(shown)
      expect(parsed.error?.issues ?? []).toEqual([])
    }
    const shown = withCopies(withImages, allCopies)
    if (shown?.source !== 'bluesky') throw new Error('Not Bluesky')
    expect(shown.payload.author.avatar).toBe(allCopies[key('me')]!.src)
    expect(shown.payload.images).toEqual([
      { alt: 'One', ...allCopies[key('a')] },
      { alt: 'Two', ...allCopies[key('b')] },
    ])
    expect(shown.payload.quote?.author.avatar).toBe(allCopies[key('friend', OTHER)]!.src)
    // Everything else is as stored.
    expect({ ...shown.payload, author: null, images: null, quote: null }).toEqual({
      ...withImages.payload,
      author: null,
      images: null,
      quote: null,
    })
  })

  it('is not public while any one image has no copy', () => {
    for (const stored of [withImages, withLink, withVideo]) {
      const needed = blueskyAdapter.media(stored.payload)!
      for (const { key: gone } of needed) {
        const { [gone]: _gone, ...fewer } = allCopies
        expect(withCopies(stored, fewer), `${stored.id} without ${gone}`).toBeNull()
        expect(missingCopies(stored, fewer)?.map((m) => m.key)).toEqual([gone])
      }
      expect(missingCopies(stored, allCopies)).toEqual([])
      expect(missingCopies(stored, undefined)).toEqual(needed)
    }
  })

  it('leaves entries of other sources and images already on the site as they are', () => {
    const others = buildFixtureTrail(defaultSettings).filter(
      (i) => i.entry.source !== 'bluesky' && i.entry.source !== 'youtube'
    )
    for (const { entry: stored } of others) expect(withCopies(stored, allCopies)).toBe(stored)
    const onSite = entry({ author: author(defaultSettings.avatarUrl) })
    expect(withCopies(onSite, undefined)).toEqual(onSite)
  })

  it('is previewed with copies where there are some and Bluesky’s own images for the rest', () => {
    const preview = withCopiesForPreview(withImages, copiesOf(['a']))
    if (preview.source !== 'bluesky') throw new Error('Not Bluesky')
    expect(preview.payload.author.avatar).toBe(at.avatar('me'))
    expect(preview.payload.images).toEqual([
      { alt: 'One', ...copiesOf(['a'])[key('a')] },
      // No size from Bluesky: one that lays nothing out (the card fills its boxes).
      { src: at.image('b'), alt: 'Two', width: 1, height: 1 },
    ])
    const video = withCopiesForPreview(withVideo, undefined)
    if (video.source !== 'bluesky') throw new Error('Not Bluesky')
    expect(video.payload.video?.still).toEqual(withVideo.payload.video!.still)
    expect(storedEntrySchema.safeParse(preview).success).toBe(true)
    const others = buildFixtureTrail(defaultSettings).filter(
      (i) => i.entry.source !== 'bluesky' && i.entry.source !== 'youtube'
    )
    for (const { entry: stored } of others) expect(withCopiesForPreview(stored, {})).toBe(stored)
  })
})

describe('a stored record of copies', () => {
  it('is read as far as it can be', () => {
    const good = { src: '/media/trail/a-rs-800x600.webp', width: 800, height: 600 }
    expect(
      readCopies({
        a: good,
        b: { ...good, width: 0 },
        c: { ...good, height: 1.5 },
        d: { ...good, src: 7 },
        e: null,
        f: 'x',
      })
    ).toEqual({ a: good })
    for (const value of [undefined, null, 'x', [], [good], {}, { b: { src: 'x' } }])
      expect(readCopies(value), JSON.stringify(value)).toBeUndefined()
  })

  it('never makes a public entry out of a copy it cannot read', () => {
    const { src } = allCopies[key('v')]!
    for (const bad of [
      { src, width: 0, height: 600 },
      { src, width: 800 },
      { src: 42, width: 800, height: 600 },
      'copy',
      null,
    ]) {
      const copies = { ...allCopies, [key('v')]: bad }
      expect(withCopies(withVideo, copies), JSON.stringify(bad)).toBeNull()
    }
    // Inherited keys are no copies.
    expect(withCopies(withVideo, Object.create(allCopies))).toBeNull()
  })

  it('never throws on a payload that is not what it should be', () => {
    const payloads: unknown[] = [
      null,
      'x',
      [],
      {},
      { author: null, images: 'x' },
      { images: [null, 'x', { src: 5 }] },
      { external: { thumb: 'x' } },
      { external: 'x', quote: 'x', video: 'x' },
      { quote: { author: { avatar: 5 } } },
      { video: { still: null } },
    ]
    for (const payload of payloads) {
      const broken = { ...withImages, payload } as unknown as StoredEntry
      expect(() => withCopies(broken, allCopies)).not.toThrow()
      expect(() => withCopiesForPreview(broken, allCopies)).not.toThrow()
      expect(() => remoteMedia(broken)).not.toThrow()
      expect(() => blueskyAdapter.media(payload)).not.toThrow()
    }
  })
})
