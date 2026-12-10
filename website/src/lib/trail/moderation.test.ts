import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import { remoteMedia } from './copies'
import type { TrailItem } from './item'
import { checkTrailItemChange, type TrailItemPatch } from './moderation'

const items = buildFixtureTrail(defaultSettings)
const NOW = new Date('2026-12-07T10:00:00.000Z')

function fixture(test: (item: TrailItem) => boolean): TrailItem {
  const item = items.find(test)
  if (!item) throw new Error('No such fixture')
  return structuredClone(item)
}
/** A Bluesky text post: 1x1, 2x1 or 1x2. */
const pendingPost = fixture(
  (i) =>
    i.entry.source === 'bluesky' &&
    i.status === 'PENDING' &&
    i.entry.payload.images.length === 0 &&
    !i.entry.payload.external
)
const approvedPhoto = fixture((i) => i.entry.source === 'google-photos' && i.status === 'APPROVED')
const pendingMoment = fixture(
  (i) =>
    i.entry.source === 'google-photos' &&
    i.status === 'PENDING' &&
    i.entry.payload.photos.length > 2
)
const photoCount = (item: TrailItem) =>
  item.entry.source === 'google-photos' ? item.entry.payload.photos.length : 0

function check(item: TrailItem, patch: TrailItemPatch) {
  return checkTrailItemChange(item, patch, NOW)
}
function refused(item: TrailItem, patch: TrailItemPatch): string[] {
  const result = check(item, patch)
  if (result.ok) throw new Error(`Expected a refusal for ${JSON.stringify(patch)}`)
  return result.reasons
}
function accepted(item: TrailItem, patch: TrailItemPatch) {
  const result = check(item, patch)
  if (!result.ok) throw new Error(`Refused: ${result.reasons.join(' ')}`)
  return result
}

describe('trail item moderation', () => {
  it('approves a valid item and stamps the time it was approved', () => {
    const { patch, item } = accepted(pendingPost, { status: 'APPROVED' })
    expect(patch).toEqual({ status: 'APPROVED' })
    expect(item).toEqual({
      ...pendingPost,
      status: 'APPROVED',
      approvedAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    })
    // Changing an approved item keeps the time it was first approved.
    const again = accepted(approvedPhoto, { status: 'APPROVED', size: '2x2' })
    expect(again.item.approvedAt).toBe(approvedPhoto.approvedAt)
    expect(accepted(approvedPhoto, { status: 'HIDDEN' }).item.approvedAt).toBe(
      approvedPhoto.approvedAt
    )
  })

  it('changes nothing but status, size, trails, language and captions', () => {
    const patch = {
      size: '2x1',
      payload: { text: 'edited' },
      href: 'https://example.com/',
      id: 'bluesky:other',
      approvedAt: '2000-01-01T00:00:00.000Z',
    } as TrailItemPatch
    const { patch: checked, item } = accepted(pendingPost, patch)
    expect(checked).toEqual({ size: '2x1' })
    expect(item.entry).toEqual({ ...pendingPost.entry, size: '2x1' })
    expect(item.id).toBe(pendingPost.id)
    expect(item.approvedAt).toBeNull()
  })

  it('takes only sizes the card comes in', () => {
    expect(accepted(pendingPost, { size: '1x2' }).item.entry.size).toBe('1x2')
    expect(refused(pendingPost, { size: '2x2' })).toEqual([
      'This card does not come in that size; it allows 1x1, 2x1, 1x2.',
    ])
    expect(refused(pendingPost, { size: '3x3' as never })).toHaveLength(1)
  })

  it('needs at least one trail, and only the site’s', () => {
    expect(accepted(pendingPost, { locales: ['en', 'tr', 'en'] }).patch.locales).toEqual([
      'tr',
      'en',
    ])
    expect(refused(pendingPost, { locales: [] })).toEqual(['Choose at least one trail.'])
    expect(refused(pendingPost, { locales: ['tr', 'de' as never] })).toEqual(['Unknown trail.'])
    expect(refused(pendingPost, { locales: 'tr' as never })).toEqual(['Choose at least one trail.'])
  })

  it('takes a language tag, or none', () => {
    expect(accepted(pendingPost, { lang: ' en-GB ' }).item.entry.lang).toBe('en-GB')
    const cleared = accepted(pendingPost, { lang: null }).item.entry
    expect('lang' in cleared).toBe(false)
    expect(accepted(pendingPost, { lang: '' }).patch.lang).toBeNull()
    expect(refused(pendingPost, { lang: 'Türkçe' })).toHaveLength(1)
    expect(refused(pendingPost, { lang: `en-${'x'.repeat(40)}` })).toHaveLength(1)
  })

  it('takes captions on photos only, trimmed and within the schema’s limits', () => {
    expect(
      refused(pendingPost, { captions: { tr: { title: 'x', place: null, alts: [] } } })
    ).toEqual(['Only photos have captions.'])
    const n = photoCount(pendingMoment)
    const { patch, item } = accepted(pendingMoment, {
      captions: { en: { title: '  Avusor  ', place: '   ', alts: [' one ', 'two'] } },
    })
    expect(patch.captions).toEqual({ en: { title: 'Avusor', place: null, alts: ['one', 'two'] } })
    // The other trail keeps its words.
    expect(item.captions?.tr).toEqual(pendingMoment.captions?.tr)
    expect(item.captions?.en).toEqual(patch.captions?.en)

    const reasons = refused(pendingMoment, {
      captions: {
        tr: { title: 'x'.repeat(201), place: 'y'.repeat(201), alts: ['z'.repeat(1001)] },
        en: { title: null, place: null, alts: Array.from({ length: n + 1 }, () => 'alt') },
      },
    })
    expect(reasons).toEqual([
      'Turkish trail: The title is longer than 200 characters.',
      'Turkish trail: The place is longer than 200 characters.',
      'Turkish trail: Alt text 1 is longer than 1000 characters.',
      'English trail: There are more alt texts than photos.',
    ])
    expect(
      refused(pendingMoment, { captions: { de: { title: null, place: null, alts: [] } } as never })
    ).toEqual(['Captions for an unknown trail.'])
    expect(
      refused(pendingMoment, { captions: { tr: { title: 5, place: null, alts: [1] } } as never })
    ).toEqual(['Turkish trail: The title is not text.', 'Turkish trail: Alt text 1 is not text.'])
    expect(refused(pendingMoment, { captions: { tr: null } as never })).toEqual([
      'Turkish trail: The captions are not readable.',
    ])
  })

  it('approves a photo only with an alt text for every photo on every trail it is on', () => {
    const n = photoCount(pendingMoment)
    const alts = (prefix: string) => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`)
    const words = { title: 'Avusor', place: null }

    const missingEn = { ...pendingMoment, captions: { tr: pendingMoment.captions!.tr! } }
    expect(refused(missingEn, { status: 'APPROVED' })).toEqual([
      'English trail: the photo needs its title, place and alt text for this trail.',
    ])
    // On the Turkish trail only, the English words are not needed.
    expect(accepted(missingEn, { status: 'APPROVED', locales: ['tr'] }).item.status).toBe(
      'APPROVED'
    )

    const blank = alts('Photo')
    blank[1] = '   '
    expect(
      refused(pendingMoment, { status: 'APPROVED', captions: { en: { ...words, alts: blank } } })
    ).toEqual(['English trail: photo 2 needs an alt text.'])
    expect(
      refused(pendingMoment, {
        status: 'APPROVED',
        captions: { en: { ...words, alts: alts('Photo').slice(1) } },
      })
    ).toEqual([`English trail: photo ${n} needs an alt text.`])
    expect(
      accepted(pendingMoment, {
        status: 'APPROVED',
        captions: { en: { ...words, alts: alts('P') } },
      }).item.status
    ).toBe('APPROVED')

    const single = { ...approvedPhoto, status: 'PENDING' as const }
    const noAlt = { ...single.captions!.tr!, alts: [''] }
    expect(refused(single, { status: 'APPROVED', captions: { tr: noAlt } })).toEqual([
      'Turkish trail: the photo needs an alt text.',
    ])
  })

  it('keeps an approved item to the same rules when it changes', () => {
    const noAlt = { ...approvedPhoto.captions!.en!, alts: [''] }
    expect(refused(approvedPhoto, { captions: { en: noAlt } })).toEqual([
      'English trail: the photo needs an alt text.',
    ])
    // Hidden, it may be incomplete.
    expect(accepted(approvedPhoto, { status: 'HIDDEN', captions: { en: noAlt } }).item.status).toBe(
      'HIDDEN'
    )
  })

  it('approves only an entry the schema accepts on every trail it is on', () => {
    const broken = structuredClone(pendingPost)
    broken.entry.href = 'http://bsky.app/profile/x/post/1'
    expect(refused(broken, { status: 'APPROVED', locales: ['tr', 'en'] })).toEqual([
      expect.stringMatching(/^Turkish trail: the card cannot be shown \(href: /),
      expect.stringMatching(/^English trail: the card cannot be shown \(href: /),
    ])
    expect(accepted(broken, { status: 'HIDDEN' }).item.status).toBe('HIDDEN')
    expect(refused({ ...pendingPost, locales: [] }, { status: 'APPROVED' })).toEqual([
      'An approved item needs at least one trail.',
    ])
  })

  it('never sets GONE by hand, and never brings a GONE item back', () => {
    expect(refused(pendingPost, { status: 'GONE' })).toEqual([
      'GONE is set when an item is deleted at its source, not by hand.',
    ])
    const gone = { ...pendingPost, status: 'GONE' as const }
    expect(refused(gone, { status: 'APPROVED' })).toEqual([
      'This item was deleted at its source; it cannot be approved.',
    ])
    expect(accepted(gone, { status: 'HIDDEN' }).item.status).toBe('HIDDEN')
    expect(refused(pendingPost, { status: 'PUBLISHED' as never })).toEqual(['Unknown status.'])
  })

  it('lists every reason at once', () => {
    expect(refused(pendingPost, { status: 'GONE', size: '2x2', locales: [] })).toHaveLength(3)
  })
})

describe('trail item moderation of images not copied yet', () => {
  const video = fixture((i) => i.id === 'bluesky:3m7tvideotxt2')
  const copied = fixture((i) => i.id === 'bluesky:3m7tcopied002')
  const notCopied = (list: string) =>
    `Not copied to the site yet: ${list}. Copy them from Bluesky, then approve.`

  it('refuses to approve an item whose images are only at Bluesky, and says which', () => {
    expect(refused(video, { status: 'APPROVED' })).toEqual([
      notCopied("the avatar and the video's still frame"),
    ])
    // The copies in the order they were made: the avatar, image 1, image 2.
    const keys = Object.keys(copied.copies!)
    const only = (...picked: number[]): TrailItem => ({
      ...copied,
      copies: Object.fromEntries(picked.map((i) => [keys[i]!, copied.copies![keys[i]!]!])),
    })
    // Once for the item, whatever trails it is on.
    expect(refused(only(1), { status: 'APPROVED', locales: ['tr', 'en'] })).toEqual([
      notCopied('the avatar and image 2'),
    ])
    expect(refused(only(1, 2), { status: 'APPROVED' })).toEqual([
      'Not copied to the site yet: the avatar. Copy it from Bluesky, then approve.',
    ])
  })

  it('approves it once every image has a copy', () => {
    const { item } = accepted(copied, { status: 'APPROVED' })
    expect(item.copies).toEqual(copied.copies)
    expect(item.status).toBe('APPROVED')
  })

  it('still hides it, returns it to pending, and changes its size and trails', () => {
    expect(accepted(video, { status: 'HIDDEN' }).item.status).toBe('HIDDEN')
    expect(accepted({ ...video, status: 'HIDDEN' }, { status: 'PENDING' }).item.status).toBe(
      'PENDING'
    )
    expect(accepted(video, { size: '2x1', locales: ['tr', 'en'] }).item.entry.size).toBe('2x1')
    // An approved one whose copy went missing can be taken off, not changed in place.
    const approved = { ...copied, status: 'APPROVED' as const, copies: {} }
    expect(refused(approved, { size: '2x2' })).toEqual([
      notCopied('the avatar, image 1 and image 2'),
    ])
    expect(accepted(approved, { status: 'HIDDEN' }).item.status).toBe('HIDDEN')
  })

  describe('recording copies', () => {
    const keys = () => remoteMedia(video.entry).media.map((m) => m.key)
    const copy = (src: string) => ({ src, width: 1080, height: 1920 })
    const both = () => ({
      [keys()[0]!]: copy('/media/trail/bluesky/avatars/a-128x128.webp'),
      [keys()[1]!]: copy('/media/trail/bluesky/2026/b-rs-1080x1920.webp'),
    })

    it('adds the copies and approves with them, in one change', () => {
      const { patch, item } = accepted(video, { status: 'APPROVED', copies: both() })
      expect(patch).toEqual({ status: 'APPROVED', copies: both() })
      expect(item.copies).toEqual(both())
      expect(item.status).toBe('APPROVED')
      // Without the copies the same approval is refused.
      expect(refused(video, { status: 'APPROVED' })).toHaveLength(1)
    })

    it('only ever adds: a recorded copy is never replaced or removed', () => {
      const recorded = { ...video, copies: { [keys()[0]!]: copy('/media/trail/x-10x10.webp') } }
      const { patch, item } = accepted(recorded, { copies: both() })
      expect(patch).toEqual({ copies: { [keys()[1]!]: both()[keys()[1]!] } })
      expect(item.copies).toEqual({ ...both(), ...recorded.copies })
      expect(accepted(recorded, { copies: {} }).patch).toEqual({})
      expect(accepted(recorded, { copies: recorded.copies }).item.copies).toEqual(recorded.copies)
    })

    it('takes copies of the item’s own images only, on the site, with a size', () => {
      const other = remoteMedia(copied.entry).media.find((m) => m.role === 'image')!.key
      expect(refused(video, { copies: { [other]: copy('/media/trail/x-10x10.webp') } })).toEqual([
        'A copy is of an image this item does not have.',
      ])
      for (const value of [
        copy('https://cdn.bsky.app/img/avatar/plain/x'),
        copy('data:image/png;base64,AAAA'),
        copy('/other/x.webp'),
        { src: '/media/trail/x.webp', width: 0, height: 10 },
        { src: '/media/trail/x.webp' },
        'x.webp',
      ]) {
        expect(refused(video, { copies: { [keys()[1]!]: value } } as TrailItemPatch)).toEqual([
          "The copy of the video's still frame is not an image on the site.",
        ])
      }
      expect(refused(video, { copies: 'all' } as unknown as TrailItemPatch)).toEqual([
        'The copies are not readable.',
      ])
    })

    it('records nothing for an item it cannot read, or with an image it never copies', () => {
      const broken = structuredClone(copied)
      if (broken.entry.source !== 'bluesky') throw new Error('Not Bluesky')
      broken.entry.payload.images[1]!.src = 'https://example.com/b.jpg'
      expect(refused(broken, { copies: {} })).toEqual([
        'An image of this item is at an address the site does not copy from.',
      ])
      const unreadable = { ...video, entry: { ...video.entry, payload: {} } } as TrailItem
      expect(refused(unreadable, { copies: both() })).toEqual([
        "This item's stored content cannot be read (its list of images is missing), so no copy of its images can be recorded.",
      ])
    })
  })

  it('never approves an item with an image at an address the site does not copy from', () => {
    const broken = structuredClone(copied)
    if (broken.entry.source !== 'bluesky') throw new Error('Not Bluesky')
    broken.entry.payload.images[1]!.src = 'https://example.com/b.jpg'
    expect(refused(broken, { status: 'APPROVED' })).toEqual([
      "This item's stored content cannot be read (an image is at an address the site does not copy from: images.1.src), so it cannot be approved. Hide it or delete it, then add it again from its source.",
    ])
    expect(accepted(broken, { status: 'HIDDEN' }).item.status).toBe('HIDDEN')
  })
})

describe('trail item moderation of unreadable stored items', () => {
  const withPayload = (item: TrailItem, payload: unknown) =>
    ({ ...item, entry: { ...item.entry, payload } }) as TrailItem
  const review = fixture((i) => i.entry.source === 'google-maps' && i.status === 'PENDING')
  /** Half-written rows of every source, and what is missing from each. */
  const broken: [TrailItem, string][] = [
    [withPayload(pendingMoment, {}), 'its list of photos is missing'],
    [withPayload(pendingMoment, { photos: 'a.webp' }), 'its list of photos is missing'],
    [withPayload(pendingMoment, { photos: null, title: 'x' }), 'its list of photos is missing'],
    [withPayload(approvedPhoto, { photos: { 0: {} } }), 'its list of photos is missing'],
    [withPayload(pendingPost, { text: 'x' }), 'its list of images is missing'],
    [withPayload(review, { rating: 5 }), 'its list of photos is missing'],
    [withPayload(pendingPost, null), 'its content is missing'],
  ]
  const cannotRead = (what: string, so: string) =>
    `This item's stored content cannot be read (${what}), so ${so}.`
  const notApproved =
    'it cannot be approved. Hide it or delete it, then add it again from its source'

  it('can still be hidden, returned to pending, or moved between trails', () => {
    for (const [item] of broken) {
      expect(accepted(item, { status: 'HIDDEN' }).item.status, item.id).toBe('HIDDEN')
      expect(accepted(item, { status: 'PENDING' }).item.status).toBe('PENDING')
      expect(accepted({ ...item, status: 'HIDDEN' }, { locales: ['en'], lang: 'en' }).item).toEqual(
        expect.objectContaining({ locales: ['en'] })
      )
    }
  })

  it('is never approved, and the reason says what is missing and what to do', () => {
    for (const [item, what] of broken) {
      expect(refused(item, { status: 'APPROVED' }), item.id).toEqual([
        cannotRead(what, notApproved),
      ])
    }
    // An approved one that turns out unreadable can be left only by hiding or pending it.
    const [approved, what] = broken[3]!
    expect(refused(approved, { locales: ['tr'] })).toEqual([cannotRead(what, notApproved)])
  })

  it('refuses a size or words it cannot check, without throwing', () => {
    for (const [item, what] of broken) {
      expect(refused(item, { size: '2x1' })).toEqual([
        cannotRead(what, 'its size cannot be changed'),
      ])
    }
    const [photo, what] = broken[0]!
    expect(
      refused(photo, { captions: { tr: { title: 'Avusor', place: null, alts: ['bir'] } } })
    ).toEqual([cannotRead(what, 'its words cannot be changed')])
  })

  it('reads stored captions that are not an object as missing', () => {
    for (const captions of [null, 'text', 7, ['tr'], { tr: 'text', en: [] }]) {
      const item = { ...pendingMoment, captions } as unknown as TrailItem
      const reasons = refused(item, { status: 'APPROVED' })
      expect(reasons, JSON.stringify(captions)).toEqual([
        'Turkish trail: the photo needs its title, place and alt text for this trail.',
        'English trail: the photo needs its title, place and alt text for this trail.',
      ])
      // Typing the words for one trail keeps nothing unreadable of the other.
      const n = photoCount(pendingMoment)
      const tr = { title: 'Avusor', place: null, alts: Array.from({ length: n }, () => 'alt') }
      const { item: next } = accepted(item, { captions: { tr } })
      expect(next.captions).toEqual({ tr })
    }
  })

  it('never throws, whatever the payload and the change', () => {
    const payloads = [undefined, null, 0, 'x', [], {}, { photos: {} }, { images: 1, photos: 'y' }]
    const patches: TrailItemPatch[] = [
      { status: 'APPROVED' },
      { status: 'HIDDEN' },
      { size: '1x1' },
      { locales: ['tr', 'en'] },
      { captions: { en: { title: null, place: null, alts: [] } } },
      { status: 'APPROVED', size: '2x2', captions: { tr: { title: 'x', place: null, alts: [] } } },
    ]
    for (const base of [pendingPost, pendingMoment, approvedPhoto, review]) {
      for (const payload of payloads) {
        for (const patch of patches) {
          const result = check(withPayload(base, payload), patch)
          expect(typeof result.ok).toBe('boolean')
        }
      }
    }
  })
})
