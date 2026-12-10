import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../site'
import type { TrailItem } from '../trail/item'
import { buildFixtureTrail } from './fixtures/trail'
import { toExternalEntry, toTrailItem } from './mappers'

const items = buildFixtureTrail(defaultSettings)
const photo = items.find((i) => i.entry.source === 'google-photos' && i.status === 'APPROVED')!
const post = items.find((i) => i.entry.source === 'bluesky' && i.status === 'APPROVED')!
const copied = items.find((i) => i.copies)!

/** A model row as the admin API returns it: JSON fields as JSON text, absent fields as null. */
function apiRow(item: TrailItem, change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: item.id,
    source: item.entry.source,
    externalId: item.id.split(':')[1],
    status: item.status,
    occurredAt: item.entry.occurredAt,
    url: item.entry.href,
    lang: item.entry.lang ?? null,
    size: item.entry.size,
    locales: item.locales,
    payload: JSON.stringify(item.entry.payload),
    captions: item.captions ? JSON.stringify(item.captions) : null,
    copies: item.copies ? JSON.stringify(item.copies) : null,
    approvedAt: item.approvedAt,
    syncedAt: item.syncedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...change,
  }
}

describe('external item mappers', () => {
  it('reads a model row with its JSON fields as text, as maps, or as text encoded twice', () => {
    for (const item of [post, photo, copied]) {
      expect(toTrailItem(apiRow(item))).toEqual(item)
      const maps = apiRow(item, {
        payload: item.entry.payload,
        captions: item.captions ?? null,
        copies: item.copies ?? null,
      })
      expect(toTrailItem(maps)).toEqual(item)
      const twice = apiRow(item, { payload: JSON.stringify(JSON.stringify(item.entry.payload)) })
      expect(toTrailItem(twice)).toEqual(item)
    }
  })

  it('returns null for a row it cannot read', () => {
    expect(toTrailItem(null)).toBeNull()
    expect(toTrailItem(apiRow(post, { id: undefined }))).toBeNull()
    expect(toTrailItem(apiRow(post, { source: 'mastodon' }))).toBeNull()
    expect(toTrailItem(apiRow(post, { size: '3x3' }))).toBeNull()
    expect(toTrailItem(apiRow(post, { occurredAt: null }))).toBeNull()
    expect(toTrailItem(apiRow(post, { payload: '{"text": ' }))).toBeNull()
    expect(toTrailItem(apiRow(post, { payload: '[1, 2]' }))).toBeNull()
    expect(toTrailItem(apiRow(post, { payload: null }))).toBeNull()
  })

  it('defaults to what keeps an item off the trails', () => {
    const item = toTrailItem(
      apiRow(post, { status: 'PUBLISHED', locales: ['en', 'de', null, 'tr', 'en'], url: '' })
    )!
    expect(item.status).toBe('PENDING')
    expect(item.locales).toEqual(['tr', 'en'])
    expect(item.entry.href).toBeNull()
    expect(toTrailItem(apiRow(post, { locales: null }))!.locales).toEqual([])
    expect(toTrailItem(apiRow(post, { locales: 'tr' }))!.locales).toEqual([])
    const noLang = toTrailItem(apiRow(post, { lang: null }))!.entry
    expect('lang' in noLang).toBe(false)
  })

  it('reads captions per trail, and ignores the unreadable', () => {
    const captions = { tr: { title: 'Başlık', place: '', alts: ['bir', 2] }, de: { title: 'x' } }
    expect(toTrailItem(apiRow(photo, { captions: JSON.stringify(captions) }))!.captions).toEqual({
      tr: { title: 'Başlık', place: null, alts: ['bir', ''] },
    })
    expect('captions' in toTrailItem(apiRow(photo, { captions: '{oops' }))!).toBe(false)
    expect('captions' in toTrailItem(apiRow(photo, { captions: { de: {} } }))!).toBe(false)
  })

  it('reads the copies that can be read, and none from a row without them', () => {
    const [first, second] = Object.keys(copied.copies!)
    const partly = { ...copied.copies, [second!]: { src: 5, width: 1, height: 1 } }
    expect(toTrailItem(apiRow(copied, { copies: JSON.stringify(partly) }))!.copies).toEqual({
      [first!]: copied.copies![first!],
      ...Object.fromEntries(
        Object.entries(copied.copies!).filter(([key]) => key !== first && key !== second)
      ),
    })
    for (const copies of [null, undefined, '{oops', '[]', '{}', 7])
      expect('copies' in toTrailItem(apiRow(copied, { copies }))!, String(copies)).toBe(false)
  })

  it('keeps a half-written row, so the admin can hide or delete it', () => {
    for (const payload of ['{}', '{"photos": "a.webp"}', { photos: null }, { title: 'x' }]) {
      const item = toTrailItem(apiRow(photo, { payload, captions: 'not json' }))
      expect(item, JSON.stringify(payload)).not.toBeNull()
      expect(item!.entry.payload).toEqual(
        typeof payload === 'string' ? JSON.parse(payload) : payload
      )
      expect('captions' in item!).toBe(false)
    }
    for (const captions of ['"text"', '[1, 2]', '42', { tr: 'text', en: [] }]) {
      expect('captions' in toTrailItem(apiRow(photo, { captions }))!).toBe(false)
    }
  })

  it('reads a public trail item into an entry', () => {
    const shaped = {
      id: photo.id,
      source: 'google-photos',
      occurredAt: photo.entry.occurredAt,
      href: null,
      lang: null,
      size: photo.entry.size,
      payload: JSON.stringify(photo.entry.payload),
    }
    const { lang: _, ...withoutLang } = photo.entry
    expect(toExternalEntry(shaped)).toEqual(withoutLang)
    expect(toExternalEntry({ ...shaped, lang: 'en', payload: photo.entry.payload })).toEqual({
      ...withoutLang,
      lang: 'en',
    })
    expect(toExternalEntry({ ...shaped, href: 'https://bsky.app/x' })?.href).toBe(
      'https://bsky.app/x'
    )
    expect(toExternalEntry({ ...shaped, payload: 'not json' })).toBeNull()
    expect(toExternalEntry({ ...shaped, source: 'post' })).toBeNull()
    expect(toExternalEntry(null)).toBeNull()
  })
})
