import { describe, expect, it } from 'vitest'
import {
  avatarAt,
  CHANNEL,
  channelAnswer,
  playlistAnswer,
  vid,
  videoResource,
  videosAnswer,
} from '../../../../test/youtube'
import { withCopies, withCopiesForPreview, type MediaCopies, type RemoteMedia } from '../../copies'
import type { StoredYouTubeEntry, StoredYouTubePayload } from '../../entry'
import { publicEntry, type TrailItem } from '../../item'
import { checkTrailItemChange } from '../../moderation'
import { externalEntrySchema, storedEntrySchema } from '../../schemas'
import { youtubeAdapter } from '.'
import { pullYouTube, type YouTubePull } from './pull'
import { frameUrl, thumbnailUrl } from './urls'

const id = vid('media')
const author = {
  name: 'Test Person',
  handle: '@testperson',
  url: `https://www.youtube.com/channel/${CHANNEL}`,
  avatar: avatarAt(240),
}
const thumbnail = { src: thumbnailUrl(id, 'maxresdefault'), width: 1280, height: 720, alt: '' }
const frame = { src: frameUrl(id), alt: '' }

function payload(fields: Partial<StoredYouTubePayload> = {}): StoredYouTubePayload {
  return {
    videoId: id,
    kind: 'short',
    title: 'A Short',
    description: '',
    channel: author,
    thumbnail,
    frame,
    durationSeconds: 41,
    stats: { views: 10, likes: 1 },
    ...fields,
  }
}

function entry(fields: Partial<StoredYouTubePayload> = {}): StoredYouTubeEntry {
  return {
    source: 'youtube',
    id: `youtube:${id}`,
    occurredAt: '2026-11-30T10:00:00.000Z',
    href: `https://www.youtube.com/shorts/${id}`,
    lang: 'en',
    size: '2x2',
    payload: payload(fields),
  }
}

const copy = (name: string, width: number, height: number) => ({
  src: `/media/trail/youtube/2026/${name}-${width}x${height}.webp`,
  width,
  height,
})
/** Invented copies of every image `media` lists. */
const copiesFor = (media: RemoteMedia[]): MediaCopies =>
  Object.fromEntries(
    media.map((m, i) => [m.key, copy(`${m.role}${i}`, m.role === 'avatar' ? 128 : 720, 1280)])
  )

const avatarMedia = { key: 'avatar/testchannelavatarpath00', url: avatarAt(240), role: 'avatar' }

describe('the images a YouTube item needs', () => {
  it('is the avatar and the picture its card draws: a Short’s frame, falling back to its thumbnail', () => {
    expect(youtubeAdapter.media(payload())).toEqual([
      avatarMedia,
      { key: `${id}/frame`, url: frameUrl(id), role: 'frame', fallback: thumbnail.src },
    ])
  })

  it('is a video’s thumbnail, and a Short’s when it has no frame', () => {
    const expected = [
      avatarMedia,
      { key: `${id}/thumbnail`, url: thumbnail.src, role: 'thumbnail' },
    ]
    expect(youtubeAdapter.media(payload({ kind: 'video', frame: null }))).toEqual(expected)
    expect(youtubeAdapter.media(payload({ frame: null }))).toEqual(expected)
    // A video with a frame still shows its thumbnail.
    expect(youtubeAdapter.media(payload({ kind: 'video' }))).toEqual(expected)
  })

  it('needs nothing that is on the site already, or that there is none of', () => {
    const site = {
      src: '/media/trail/youtube/2026/a-720x1280.webp',
      width: 720,
      height: 1280,
      alt: '',
    }
    expect(
      youtubeAdapter.media(payload({ frame: site, channel: { ...author, avatar: null } }))
    ).toEqual([])
    expect(
      youtubeAdapter.media(
        payload({
          frame: site,
          channel: { ...author, avatar: 'https://secure.gravatar.com/avatar/abc' },
        })
      )
    ).toEqual([])
  })

  it('makes an item with any other address unusable, the picture it does not draw too', () => {
    const cases: Partial<StoredYouTubePayload>[] = [
      { channel: { ...author, avatar: 'https://example.com/me.png' } },
      { channel: { ...author, avatar: thumbnail.src } },
      { frame: { src: frameUrl(vid('other')), alt: '' } },
      { frame: { src: thumbnail.src, alt: '' } },
      { thumbnail: { ...thumbnail, src: thumbnailUrl(vid('other'), 'hqdefault') } },
      { thumbnail: { ...thumbnail, src: 'https://i9.ytimg.com/vi/x/hqdefault.jpg' } },
    ]
    // Even with copies of everything its card shows.
    const shown = copiesFor(youtubeAdapter.media(payload())!)
    for (const fields of cases) {
      expect(youtubeAdapter.media(payload(fields)), JSON.stringify(fields)).toBeNull()
      expect(withCopies(entry(fields), shown), JSON.stringify(fields)).toBeNull()
    }
  })
})

describe('a YouTube item with its copies', () => {
  const all = copiesFor(youtubeAdapter.media(payload())!)

  it('gives a visitor the copies, and leaves out the picture its card does not draw', () => {
    const shown = withCopies(entry(), all)
    expect(shown).not.toBeNull()
    if (shown?.source !== 'youtube') throw new Error('Not YouTube')
    expect(shown.payload.channel.avatar).toBe(all['avatar/testchannelavatarpath00']!.src)
    expect(shown.payload.frame).toEqual({ alt: '', ...all[`${id}/frame`] })
    expect(shown.payload.thumbnail).toBeNull()
    expect(externalEntrySchema.safeParse(shown).success).toBe(true)
  })

  it('keeps a copy of the picture it does not draw', () => {
    const thumb = copy('t', 1280, 720)
    const shown = withCopies(entry(), { ...all, [`${id}/thumbnail`]: thumb })
    if (shown?.source !== 'youtube') throw new Error('Not YouTube')
    expect(shown.payload.thumbnail).toEqual({ alt: '', ...thumb })
  })

  it('is not public while one image its card shows has no copy', () => {
    for (const key of Object.keys(all)) {
      const { [key]: _, ...rest } = all
      expect(withCopies(entry(), rest), key).toBeNull()
    }
    // A copy of the thumbnail does not stand in for the frame.
    expect(
      withCopies(entry(), {
        ...all,
        [`${id}/frame`]: undefined,
        [`${id}/thumbnail`]: copy('t', 1, 1),
      })
    ).toBeNull()
  })

  it('finds its copies again in fresh data naming another size of the same pictures', () => {
    const fresh = entry({
      thumbnail: { src: thumbnailUrl(id, 'sddefault'), width: 640, height: 480, alt: '' },
      channel: { ...author, avatar: avatarAt(88) },
    })
    expect(withCopies(fresh, all)).not.toBeNull()
  })

  it('is previewed from YouTube where there is no copy, at a size that lays nothing out', () => {
    const preview = withCopiesForPreview(entry(), {})
    if (preview.source !== 'youtube') throw new Error('Not YouTube')
    expect(preview.payload.frame).toEqual({ ...frame, width: 1, height: 1 })
    expect(preview.payload.thumbnail).toEqual(thumbnail)
    expect(preview.payload.channel.avatar).toBe(avatarAt(240))
    expect(storedEntrySchema.safeParse(preview).success).toBe(true)
    const copied = withCopiesForPreview(entry(), all)
    if (copied.source !== 'youtube') throw new Error('Not YouTube')
    expect(copied.payload.frame).toEqual({ alt: '', ...all[`${id}/frame`] })
  })

  it('cannot be approved before its copies are recorded, and can be after', () => {
    const item: TrailItem = {
      id: `youtube:${id}`,
      status: 'PENDING',
      locales: ['en'],
      entry: entry(),
      approvedAt: null,
      syncedAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    const refused = checkTrailItemChange(item, { status: 'APPROVED' })
    expect(refused).toEqual({
      ok: false,
      reasons: [
        "Not copied to the site yet: the avatar and the Short's frame. Copy them from YouTube, then approve.",
      ],
    })
    const copied = checkTrailItemChange(item, { status: 'APPROVED', copies: all })
    expect(copied.ok).toBe(true)
    // Hiding needs no copies.
    expect(checkTrailItemChange(item, { status: 'HIDDEN' }).ok).toBe(true)
    // A copy of an image its card does not show, or that is not its own, is refused.
    for (const key of [`${id}/thumbnail`, 'avatar/someoneelse0000000'])
      expect(checkTrailItemChange(item, { copies: { [key]: copy('a', 128, 128) } }), key).toEqual({
        ok: false,
        reasons: ['A copy is of an image this item does not have.'],
      })
  })
})

/** The items a run over varied invented uploads produces, the way the sync gets them. */
async function produced(): Promise<YouTubePull> {
  const day = (n: number) =>
    new Date(Date.parse('2026-12-01T10:00:00Z') - n * 86_400_000).toISOString()
  const uploads: [string, Parameters<typeof videoResource>[0]][] = [
    ['short', { id: vid('short'), duration: 'PT41S', player: [563, 1000], defaultLanguage: 'tr' }],
    ['video', { id: vid('video'), defaultAudioLanguage: 'en-US' }],
    ['rule', { id: vid('rule'), duration: 'PT2M', player: null }],
    ['square', { id: vid('square'), duration: 'PT30S', player: [1000, 1000] }],
    [
      'small',
      { id: vid('small'), thumbnails: ['default', 'medium', 'high'], likes: null, views: '0' },
    ],
    ['bare', { id: vid('bare'), thumbnails: [], description: '' }],
    [
      'long',
      {
        id: vid('long'),
        duration: 'PT11H59M59S',
        title: 'T'.repeat(100),
        description: 'D'.repeat(5000),
      },
    ],
    ['foreign', { id: vid('foreign'), defaultLanguage: 'de', title: 'Ein Titel' }],
  ]
  const ids = uploads.map(([, options]) => options.id)
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
  const replies = [
    json(channelAnswer()),
    json(playlistAnswer(ids.map((v, i) => [v, day(i + 1)]))),
    json(
      videosAnswer(
        ...uploads.map(([, options], i) => videoResource({ ...options, publishedAt: day(i + 1) }))
      )
    ),
    json(playlistAnswer([[vid('short'), day(1)]], 'more')),
  ]
  const fetch = (async () => replies.shift()!) as unknown as typeof globalThis.fetch
  return pullYouTube({
    config: { channelId: CHANNEL, cutoff: null, defaultLang: 'tr' },
    cursor: null,
    fetch,
    secret: 'testkey',
    limits: { pauseMs: 0, shortsPages: 1 },
  })
}

describe('every item the adapter produces', () => {
  it('is public with invented copies of its images, and not with one missing', async () => {
    const result = await produced()
    expect(result.error).toBeNull()
    expect(result.items).toHaveLength(8)
    expect(new Set(result.items.map((i) => i.payload.kind))).toEqual(new Set(['short', 'video']))
    for (const incoming of result.items) {
      const media = youtubeAdapter.media(incoming.payload)!
      expect(media.length, incoming.externalId).toBe(2)
      const item = {
        status: 'APPROVED' as const,
        locales: incoming.locales,
        entry: {
          source: 'youtube' as const,
          id: `youtube:${incoming.externalId}`,
          occurredAt: incoming.occurredAt,
          href: incoming.url,
          ...(incoming.lang ? { lang: incoming.lang } : {}),
          size: incoming.size,
          payload: incoming.payload,
        },
      }
      expect(storedEntrySchema.safeParse(item.entry).success, incoming.externalId).toBe(true)
      const locale = incoming.locales[0]!
      const copies = copiesFor(media)
      const shown = publicEntry({ ...item, copies }, locale)
      expect(shown, incoming.externalId).not.toBeNull()
      expect(externalEntrySchema.safeParse(shown).success, incoming.externalId).toBe(true)
      expect(JSON.stringify(shown)).not.toMatch(/ytimg|ggpht/)
      for (const key of Object.keys(copies)) {
        const { [key]: _, ...rest } = copies
        expect(
          publicEntry({ ...item, copies: rest }, locale),
          `${incoming.externalId} ${key}`
        ).toBeNull()
      }
    }
  })
})
