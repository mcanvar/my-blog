import { describe, expect, it } from 'vitest'
import {
  avatarAt,
  CHANNEL,
  channelAnswer,
  videoResource,
  type VideoOptions,
} from '../../../test/youtube'
import type { MediaCopies } from '../copies'
import type { StoredYouTubePayload } from '../entry'
import { publicEntry, type TrailItem } from '../item'
import { externalEntrySchema } from '../schemas'
import { incomingEntry } from '../sources/adapter'
import { frameUrl, thumbnailUrl } from '../sources/youtube/urls'
import {
  readChannel,
  readVideos,
  shapeOrReason,
  type YouTubeConfig,
  type YouTubeIncoming,
} from '../sources/youtube/videos'
import { decideYouTubeWrite, newTrailItem, type StoredRow } from './write'

/* What a sync writes for a YouTube item, given what is stored: the rules Bluesky's follow. */

const NOW = new Date('2026-12-10T12:00:00.000Z')
const DAY = 86_400_000
const ID = 'syncvideo01'
const config: YouTubeConfig = { channelId: CHANNEL, cutoff: null, defaultLang: 'tr' }
const channel = readChannel(channelAnswer(), CHANNEL)!
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString()

interface Options extends Partial<VideoOptions> {
  /** What YouTube's list of Shorts says; by the rule when it does not reach the video. */
  listed?: 'short' | 'video' | 'unknown'
}

/** The incoming item the adapter makes of one video. */
function incoming({ listed = 'video', ...options }: Options = {}): YouTubeIncoming {
  const { videos } = readVideos([
    videoResource({ id: ID, publishedAt: daysAgo(3), defaultLanguage: 'en', ...options }),
  ])
  const shorts =
    listed === 'unknown'
      ? null
      : { ids: new Set(listed === 'short' ? [ID] : []), coveredFrom: Number.NEGATIVE_INFINITY }
  const shaped = shapeOrReason(videos.get(ID)!, channel, shorts, config)
  if ('reason' in shaped) throw new Error(shaped.reason)
  return shaped.item
}
const short = (options: Options = {}) =>
  incoming({ listed: 'short', duration: 'PT41S', player: [563, 1000], ...options })

const row = (item: TrailItem): StoredRow => ({
  item,
  payload: JSON.parse(JSON.stringify(item.entry.payload)),
  updatedAt: item.updatedAt,
})

function written(stored: TrailItem, decision: ReturnType<typeof decideYouTubeWrite>): TrailItem {
  if (decision.kind !== 'update') return stored
  return {
    ...stored,
    entry: { ...stored.entry, payload: decision.payload } as TrailItem['entry'],
    syncedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  }
}

const stored = (item: YouTubeIncoming) =>
  newTrailItem(item, new Date(NOW.getTime() - DAY), 'youtube')
const payloadOf = (item: TrailItem) => item.entry.payload as StoredYouTubePayload
const copy = (name: string, width = 128, height = 128) => ({
  src: `/media/trail/youtube/${name}-${width}x${height}.webp`,
  width,
  height,
})
const avatarKey = 'avatar/testchannelavatarpath00'

/** Approved on both trails, its avatar and the picture its card draws copied. */
function approved(item: YouTubeIncoming, copies: MediaCopies): TrailItem {
  return {
    ...stored(item),
    status: 'APPROVED',
    locales: ['tr', 'en'],
    copies,
    approvedAt: daysAgo(1),
  }
}
const videoCopies: MediaCopies = {
  [avatarKey]: copy('avatar'),
  [`${ID}/thumbnail`]: copy('thumb', 1280, 720),
}

const visibleOn = (item: TrailItem) =>
  (['tr', 'en'] as const).filter((locale) => {
    const entry = publicEntry(item, locale)
    return !!entry && externalEntrySchema.safeParse(entry).success
  })

describe('a YouTube item the sync has not stored', () => {
  it('is pending, with the adapter’s size, the trail of its language and no copies', () => {
    const fresh = incoming()
    const decision = decideYouTubeWrite(null, fresh, NOW)
    expect(decision).toEqual({
      kind: 'create',
      item: {
        id: `youtube:${ID}`,
        status: 'PENDING',
        locales: ['en'],
        entry: incomingEntry('youtube', fresh),
        approvedAt: null,
        syncedAt: NOW.toISOString(),
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      },
    })
    if (decision.kind !== 'create') return
    expect(decision.item.entry).toMatchObject({ source: 'youtube', size: fresh.size })
    expect(decision.item).not.toHaveProperty('copies')
    const shortItem = decideYouTubeWrite(null, short({ defaultLanguage: undefined }), NOW)
    expect(shortItem.kind === 'create' && shortItem.item).toMatchObject({
      locales: ['tr'],
      entry: { size: '2x2', href: `https://www.youtube.com/shorts/${ID}` },
    })
  })
})

describe('a YouTube item the sync has stored', () => {
  it('writes nothing when YouTube says what is stored, whatever the order of its keys', () => {
    const fresh = incoming()
    const item = stored(fresh)
    expect(decideYouTubeWrite(row(item), fresh, NOW)).toEqual({ kind: 'unchanged' })
    const reversed = Object.fromEntries(Object.entries(payloadOf(item)).reverse())
    expect(decideYouTubeWrite({ ...row(item), payload: reversed }, fresh, NOW)).toEqual({
      kind: 'unchanged',
    })
  })

  it('writes what YouTube says changed: title, description, counts, pictures, channel', () => {
    const item = stored(incoming())
    const fresh = incoming({
      title: 'A new title',
      description: 'A new description.',
      views: '9000',
      likes: '80',
      thumbnails: ['default', 'medium', 'high'],
    })
    const decision = decideYouTubeWrite(row(item), fresh, NOW)
    expect(decision).toEqual({ kind: 'update', payload: fresh.payload, kept: 0, held: false })
  })

  for (const status of ['PENDING', 'APPROVED', 'HIDDEN', 'GONE'] as const) {
    it(`decides only the payload of a ${status} item, never what the owner decided`, () => {
      const owned: TrailItem = {
        ...stored(incoming()),
        status,
        locales: ['tr'],
        entry: { ...stored(incoming()).entry, size: '1x1', lang: 'tr' },
        copies: videoCopies,
        approvedAt: status === 'PENDING' ? null : daysAgo(2),
      }
      const decision = decideYouTubeWrite(row(owned), incoming({ title: 'Yeni başlık' }), NOW)
      expect(Object.keys(decision).sort()).toEqual(['held', 'kept', 'kind', 'payload'])
      const after = written(owned, decision)
      expect(after.status).toBe(status)
      expect(after.entry.size).toBe('1x1')
      expect(after.locales).toEqual(['tr'])
      expect(after.entry.lang).toBe('tr')
      expect(after.entry.href).toBe(owned.entry.href)
      expect(after.copies).toEqual(videoCopies)
      expect(after.approvedAt).toBe(owned.approvedAt)
      expect(payloadOf(after).title).toBe('Yeni başlık')
    })
  }

  it('keeps Short or video as stored, with its frame, whatever YouTube’s list says now', () => {
    // The owner made a video a Short: it keeps the frame the Short's card draws.
    const asShort = stored(incoming())
    asShort.entry.payload = {
      ...payloadOf(asShort),
      kind: 'short',
      frame: { src: frameUrl(ID), alt: '' },
    }
    const decision = decideYouTubeWrite(row(asShort), incoming({ views: '5' }), NOW)
    expect(decision.kind === 'update' && decision.payload).toMatchObject({
      kind: 'short',
      frame: { src: frameUrl(ID) },
      stats: { views: 5 },
    })
    // And a Short made a video keeps no frame, and stays as it is when nothing else changed.
    const asVideo = stored(short())
    asVideo.entry.payload = { ...payloadOf(asVideo), kind: 'video', frame: null }
    expect(decideYouTubeWrite(row(asVideo), short(), NOW)).toEqual({ kind: 'unchanged' })
    // Told by the rule this time: what is stored stays too.
    const byRule = short({ listed: 'unknown', duration: 'PT4M', player: [1000, 563] })
    expect(byRule.incomplete).toEqual(['kind'])
    expect(decideYouTubeWrite(row(stored(short())), byRule, NOW)).toMatchObject({
      kind: 'update',
      payload: { kind: 'short', frame: { src: frameUrl(ID) }, durationSeconds: 240 },
    })
  })

  it('refreshes views and likes only while the video is younger than 30 days', () => {
    for (const [days, refreshed] of [
      [29, true],
      [31, false],
      [400, false],
    ] as const) {
      const publishedAt = daysAgo(days)
      const item = stored(incoming({ publishedAt }))
      const counted = incoming({ publishedAt, views: '777', likes: '77' })
      expect(decideYouTubeWrite(row(item), counted, NOW).kind, `${days} days`).toBe(
        refreshed ? 'update' : 'unchanged'
      )
      const retitled = incoming({ publishedAt, views: '777', title: 'Düzeltildi' })
      const update = decideYouTubeWrite(row(item), retitled, NOW)
      expect(update.kind === 'update' && update.payload.stats.views).toBe(refreshed ? 777 : 1234)
    }
  })

  it('keeps an approved item on its trails when the channel changes its avatar', () => {
    const item = approved(incoming(), videoCopies)
    expect(visibleOn(item)).toEqual(['tr', 'en'])
    const newAvatar = channelAnswer({
      snippet: {
        title: 'New Name',
        customUrl: '@testperson',
        thumbnails: {
          medium: {
            url: avatarAt(240).replace('testchannelavatarpath00', 'anotheravatarpath0000'),
          },
        },
      },
    })
    const fresh: YouTubeIncoming = {
      ...incoming(),
      payload: { ...incoming().payload, channel: readChannel(newAvatar, CHANNEL)!.author },
    }
    const decision = decideYouTubeWrite(row(item), fresh, NOW)
    expect(decision).toMatchObject({ kind: 'update', kept: 1, held: false })
    const after = written(item, decision)
    expect(payloadOf(after).channel).toMatchObject({ name: 'New Name', avatar: avatarAt(240) })
    expect(visibleOn(after)).toEqual(['tr', 'en'])
    // A pending item whose avatar is not copied takes the new one.
    const pending = stored(incoming())
    const taken = decideYouTubeWrite(row(pending), fresh, NOW)
    expect(taken.kind === 'update' && taken.payload.channel.avatar).toBe(
      fresh.payload.channel.avatar
    )
  })

  it('takes only the counts when new content would take an approved item off a trail', () => {
    const item = approved(incoming(), videoCopies)
    const fresh = (thumbnail: StoredYouTubePayload['thumbnail']): YouTubeIncoming => ({
      ...incoming({ views: '4321' }),
      payload: { ...incoming({ views: '4321' }).payload, thumbnail },
    })
    // A picture at an address no copy has: the stored one stays, with the rest as YouTube says.
    const other = fresh({ src: thumbnailUrl('othervideo1', 'maxresdefault'), alt: '' })
    const kept = decideYouTubeWrite(row(item), other, NOW)
    expect(kept).toMatchObject({ kind: 'update', held: false, kept: 1 })
    expect(payloadOf(written(item, kept)).thumbnail).toEqual(payloadOf(item).thumbnail)
    // No picture at all: the card the visitor sees stays, and only the counts change.
    const held = decideYouTubeWrite(row(item), fresh(null), NOW)
    expect(held).toMatchObject({ kind: 'update', held: true, kept: 0 })
    const after = written(item, held)
    expect(payloadOf(after)).toEqual({ ...payloadOf(item), stats: { views: 4321, likes: 56 } })
    expect(visibleOn(after)).toEqual(['tr', 'en'])
  })

  it('repairs a row it cannot read with what YouTube says, and is safe to repeat', () => {
    const fresh = incoming()
    const broken: StoredRow = { item: null, payload: 'not json', updatedAt: null }
    expect(decideYouTubeWrite(broken, fresh, NOW)).toEqual({
      kind: 'update',
      payload: fresh.payload,
      kept: 0,
      held: false,
    })
    for (const payload of [{}, { kind: 'square', stats: 'x', frame: 3 }, null]) {
      const decision = decideYouTubeWrite({ item: null, payload, updatedAt: null }, fresh, NOW)
      expect(decision.kind).toBe('update')
    }
    const item = stored(incoming())
    const once = written(item, decideYouTubeWrite(row(item), incoming({ views: '2' }), NOW))
    expect(decideYouTubeWrite(row(once), incoming({ views: '2' }), NOW)).toEqual({
      kind: 'unchanged',
    })
  })
})
