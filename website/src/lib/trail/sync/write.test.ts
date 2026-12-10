import { describe, expect, it } from 'vitest'
import { at, cid, embed, feedItem, OTHER, OWNER, type PostOptions } from '../../../test/bluesky'
import type { MediaCopies } from '../copies'
import type { StoredBlueskyPayload } from '../entry'
import { publicEntry, type TrailItem } from '../item'
import { externalEntrySchema } from '../schemas'
import { incomingEntry } from '../sources/adapter'
import { readFeedPage, type BlueskyConfig, type BlueskyIncoming } from '../sources/bluesky'
import { decideWrite, newTrailItem, sameJson, type StoredRow } from './write'

const NOW = new Date('2026-12-10T12:00:00.000Z')
const DAY = 86_400_000
const config: BlueskyConfig = { did: OWNER, cutoff: null, defaultLang: 'tr' }
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString()

/** The incoming item the adapter makes of one feed item. */
function incoming(options: Partial<PostOptions> = {}): BlueskyIncoming {
  const page = readFeedPage(
    { feed: [feedItem({ rkey: '3mtest0000001', createdAt: daysAgo(3), ...options })] },
    config
  )
  const [item] = page!.items
  if (!item) throw new Error(`Not an item: ${JSON.stringify(page)}`)
  return item
}

/** The same item as a later run reads it from a cursor: its thread count unknown. */
const fromCursor = (item: BlueskyIncoming): BlueskyIncoming => ({
  ...item,
  payload: { ...item.payload, threadMore: 0 },
  incomplete: ['threadMore'],
})

function row(item: TrailItem): StoredRow {
  return {
    item,
    payload: JSON.parse(JSON.stringify(item.entry.payload)),
    updatedAt: item.updatedAt,
  }
}

/** What a store writes for a decision: the payload, and when. Nothing else. */
function written(stored: TrailItem, decision: ReturnType<typeof decideWrite>): TrailItem {
  if (decision.kind !== 'update') return stored
  const at = NOW.toISOString()
  return {
    ...stored,
    entry: { ...stored.entry, payload: decision.payload } as TrailItem['entry'],
    syncedAt: at,
    updatedAt: at,
  }
}

const key = (name: string, did = OWNER) => `${did}/${cid(name)}`
const copy = (name: string, width = 400, height = 400) => ({
  src: `/media/trail/bluesky/2026/${name}.webp`,
  width,
  height,
})

/** Stored as the owner left it: approved, on both trails, every image copied. */
function approved(item: BlueskyIncoming, copies: MediaCopies): TrailItem {
  return {
    ...newTrailItem(item, new Date(NOW.getTime() - 2 * DAY)),
    status: 'APPROVED',
    locales: ['tr', 'en'],
    copies,
    approvedAt: daysAgo(1),
  }
}

const visibleOn = (item: TrailItem) =>
  (['tr', 'en'] as const).filter((locale) => {
    const entry = publicEntry(item, locale)
    return !!entry && externalEntrySchema.safeParse(entry).success
  })

const avatarOf = (item: TrailItem) => (item.entry.payload as StoredBlueskyPayload).author.avatar

describe('the write decision: a new item', () => {
  it('is pending, with the adapter’s size, the trails of its language and no copies', () => {
    const fresh = incoming({ langs: ['en'], embed: embed.images({ name: 'one' }) })
    const decision = decideWrite(null, fresh, NOW)
    expect(decision.kind).toBe('create')
    if (decision.kind !== 'create') return
    expect(decision.item).toEqual({
      id: 'bluesky:3mtest0000001',
      status: 'PENDING',
      locales: ['en'],
      entry: incomingEntry('bluesky', fresh),
      approvedAt: null,
      syncedAt: NOW.toISOString(),
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    })
    expect(decision.item.entry.size).toBe(fresh.size)
    expect(decision.item).not.toHaveProperty('copies')
    expect(decision.item).not.toHaveProperty('captions')
  })

  it('goes to the default trail when the post names no language, to both when it names both', () => {
    const none = decideWrite(null, incoming({ langs: null }), NOW)
    const both = decideWrite(null, incoming({ langs: ['en', 'tr'] }), NOW)
    expect(none.kind === 'create' && none.item.locales).toEqual(['tr'])
    expect(both.kind === 'create' && both.item.locales).toEqual(['tr', 'en'])
  })
})

describe('the write decision: an item stored before', () => {
  it('writes nothing when Bluesky says what is stored, whatever the order of its keys', () => {
    const fresh = incoming({ embed: embed.images({ name: 'one', alt: 'Bir' }) })
    const stored = newTrailItem(fresh, NOW)
    expect(decideWrite(row(stored), fresh, NOW)).toEqual({ kind: 'unchanged' })
    const reversed = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(reversed)
        : value && typeof value === 'object'
          ? Object.fromEntries(
              Object.entries(value)
                .reverse()
                .map(([k, v]) => [k, reversed(v)])
            )
          : value
    const payload = reversed(stored.entry.payload)
    expect(JSON.stringify(payload)).not.toBe(JSON.stringify(stored.entry.payload))
    expect(decideWrite({ ...row(stored), payload }, fresh, NOW)).toEqual({ kind: 'unchanged' })
  })

  it('writes the payload when what Bluesky says changed', () => {
    const stored = newTrailItem(incoming(), NOW)
    const fresh = incoming({
      counts: { likeCount: 4, replyCount: 1 },
      author: { displayName: 'New Name' },
    })
    const decision = decideWrite(row(stored), fresh, NOW)
    expect(decision).toEqual({ kind: 'update', payload: fresh.payload, kept: 0, held: false })
  })

  for (const status of ['PENDING', 'APPROVED', 'HIDDEN', 'GONE'] as const) {
    it(`decides only the payload of a ${status} item, never what the owner decided`, () => {
      const fresh = incoming({ counts: { likeCount: 3 }, text: 'Yeni metin.' })
      const stored: TrailItem = {
        ...newTrailItem(incoming(), NOW),
        status,
        locales: ['en'],
        entry: { ...newTrailItem(incoming(), NOW).entry, size: '2x1', lang: 'en' },
        captions: { en: { title: 'x', place: null, alts: [] } },
        copies: { [key(`avatar-${OWNER}`)]: copy('me') },
        approvedAt: status === 'PENDING' ? null : daysAgo(2),
      }
      const decision = decideWrite(row(stored), fresh, NOW)
      expect(Object.keys(decision).sort()).toEqual(['held', 'kept', 'kind', 'payload'])
      const after = written(stored, decision)
      expect(after.status).toBe(stored.status)
      expect(after.entry.size).toBe('2x1')
      expect(after.locales).toEqual(['en'])
      expect(after.entry.lang).toBe('en')
      expect(after.captions).toEqual(stored.captions)
      expect(after.copies).toEqual(stored.copies)
      expect(after.approvedAt).toBe(stored.approvedAt)
      expect((after.entry.payload as StoredBlueskyPayload).text).toBe('Yeni metin.')
    })
  }

  it('keeps an approved item on its trails when the owner changes the avatar', () => {
    const before = incoming({ embed: embed.images({ name: 'photo' }) })
    const stored = approved(before, {
      [key(`avatar-${OWNER}`)]: copy('avatar'),
      [key('photo')]: copy('photo', 1000, 750),
    })
    expect(visibleOn(stored)).toEqual(['tr', 'en'])

    const fresh = incoming({
      embed: embed.images({ name: 'photo' }),
      author: { avatar: at.avatar('new-avatar'), displayName: 'New Name' },
      counts: { likeCount: 2 },
    })
    const decision = decideWrite(row(stored), fresh, NOW)
    expect(decision).toMatchObject({ kind: 'update', kept: 1, held: false })
    const after = written(stored, decision)
    // The stored image, and everything else as Bluesky says it now.
    expect(avatarOf(after)).toBe(at.avatar(`avatar-${OWNER}`))
    expect((after.entry.payload as StoredBlueskyPayload).author.name).toBe('New Name')
    expect((after.entry.payload as StoredBlueskyPayload).stats.likes).toBe(2)
    expect(visibleOn(after)).toEqual(['tr', 'en'])
  })

  it('takes the new avatar once it has a copy, or when the old one had none either', () => {
    const fresh = incoming({ author: { avatar: at.avatar('new-avatar') } })
    const copied = approved(incoming(), {
      [key(`avatar-${OWNER}`)]: copy('avatar'),
      [key('new-avatar')]: copy('new-avatar'),
    })
    const pending = newTrailItem(incoming(), NOW)
    for (const stored of [copied, pending]) {
      const decision = decideWrite(row(stored), fresh, NOW)
      expect(decision).toMatchObject({ kind: 'update', kept: 0 })
      expect(avatarOf(written(stored, decision))).toBe(at.avatar('new-avatar'))
    }
  })

  it('keeps the copied avatar of a pending item too, so it stays ready to approve', () => {
    const stored = {
      ...newTrailItem(incoming(), NOW),
      copies: { [key(`avatar-${OWNER}`)]: copy('a') },
    }
    const fresh = incoming({ author: { avatar: at.avatar('new-avatar') } })
    const decision = decideWrite(row(stored), fresh, NOW)
    expect(avatarOf(written(stored, decision))).toBe(at.avatar(`avatar-${OWNER}`))
  })

  it('takes only the counts when new content would take an approved item off a trail', () => {
    // The quote was unavailable when the item was approved; it is back, with an avatar no copy has.
    const stored = approved(incoming(), { [key(`avatar-${OWNER}`)]: copy('avatar') })
    const quoted = embed.record(embed.quoted('3mquoted00001'))
    const fresh = incoming({ embed: quoted, counts: { likeCount: 5 } })
    const decision = decideWrite(row(stored), fresh, NOW)
    expect(decision).toMatchObject({ kind: 'update', held: true, kept: 0 })
    const after = written(stored, decision)
    expect((after.entry.payload as StoredBlueskyPayload).quote).toBeNull()
    expect((after.entry.payload as StoredBlueskyPayload).stats.likes).toBe(5)
    expect(visibleOn(after)).toEqual(['tr', 'en'])
    // Nothing to take when the counts did not change either.
    expect(
      decideWrite(row(after), incoming({ embed: quoted, counts: { likeCount: 5 } }), NOW)
    ).toEqual({
      kind: 'unchanged',
    })
    // A pending item takes the quote: it is copied when it is approved.
    const pending = newTrailItem(incoming(), NOW)
    expect(written(pending, decideWrite(row(pending), fresh, NOW)).entry.payload).toMatchObject({
      quote: { url: expect.stringContaining('3mquoted00001') },
    })
  })

  it('keeps what is stored for any part this run could not read in full', () => {
    const stored = newTrailItem(incoming({ embed: embed.images({ name: 'one', alt: 'Bir' }) }), NOW)
    const partial: BlueskyIncoming = {
      ...incoming({ counts: { likeCount: 2 } }),
      incomplete: ['images', 'threadMore'],
    }
    const decision = decideWrite(row(stored), partial, NOW)
    expect(decision.kind === 'update' && decision.payload).toMatchObject({
      images: (stored.entry.payload as StoredBlueskyPayload).images,
      stats: { likes: 2 },
    })
  })

  it('counts a thread through syncedThreadMore: never down, unknown changes nothing', () => {
    const root = (count: number) => incoming({ thread: { index: 1, count } })
    const stored = newTrailItem(root(5), NOW) // 4 more
    const more = (decision: ReturnType<typeof decideWrite>) =>
      decision.kind === 'update' ? decision.payload.threadMore : 'unchanged'
    expect(more(decideWrite(row(stored), root(7), NOW))).toBe(6)
    expect(more(decideWrite(row(stored), root(3), NOW))).toBe('unchanged')
    expect(more(decideWrite(row(stored), fromCursor(root(5)), NOW))).toBe('unchanged')
    // A count this run could not complete leaves the rest of the update as it is.
    const changed = fromCursor(
      incoming({ thread: { index: 1, count: 5 }, counts: { likeCount: 9 } })
    )
    const decision = decideWrite(row(stored), changed, NOW)
    expect(decision.kind === 'update' && decision.payload).toMatchObject({
      threadMore: 4,
      stats: { likes: 9 },
    })
  })

  it('refreshes likes, reposts and replies only while the post is younger than 30 days', () => {
    for (const [days, refreshed] of [
      [29, true],
      [31, false],
      [400, false],
    ] as const) {
      const createdAt = daysAgo(days)
      const stored = newTrailItem(incoming({ createdAt }), NOW)
      const fresh = incoming({ createdAt, counts: { likeCount: 8, repostCount: 2, replyCount: 1 } })
      const decision = decideWrite(row(stored), fresh, NOW)
      expect(decision.kind, `${days} days`).toBe(refreshed ? 'update' : 'unchanged')
      // An older post still takes what else changed, with its counts as last seen.
      const edited = incoming({ createdAt, text: 'Düzeltildi.', counts: { likeCount: 8 } })
      const update = decideWrite(row(stored), edited, NOW)
      expect(update.kind === 'update' && update.payload.stats.likes).toBe(refreshed ? 8 : 0)
    }
  })

  it('repairs a row it cannot read with what Bluesky says, and leaves the rest of the row alone', () => {
    const fresh = incoming()
    const broken: StoredRow = {
      item: null,
      payload: 'not json',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    expect(decideWrite(broken, fresh, NOW)).toEqual({
      kind: 'update',
      payload: fresh.payload,
      kept: 0,
      held: false,
    })
    expect(decideWrite({ ...broken, payload: fresh.payload }, fresh, NOW)).toEqual({
      kind: 'unchanged',
    })
  })

  it('reads a stored payload that is half-written without throwing', () => {
    const stored = newTrailItem(incoming(), NOW)
    for (const payload of [{}, { stats: 'x', threadMore: -1, images: 'a' }, null]) {
      const decision = decideWrite(
        { item: { ...stored }, payload, updatedAt: null },
        incoming(),
        NOW
      )
      expect(decision.kind).toBe('update')
    }
  })

  it('compares JSON values deeply', () => {
    expect(sameJson({ a: [1, { b: 2 }], c: undefined }, { a: [1, { b: 2 }] })).toBe(true)
    expect(sameJson({ a: [1, 2] }, { a: [2, 1] })).toBe(false)
    expect(sameJson({ a: null }, { a: 0 })).toBe(false)
    expect(sameJson([], {})).toBe(false)
  })

  it('never names a post by another account as its own', () => {
    const page = readFeedPage({ feed: [feedItem({ rkey: '3mtest0000002', did: OTHER })] }, config)
    expect(page!.items).toEqual([])
  })
})
