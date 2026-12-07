import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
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
