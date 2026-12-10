import { describe, expect, it } from 'vitest'
import {
  avatarAt,
  CHANNEL,
  channelAnswer,
  OTHER_CHANNEL,
  SHORTS,
  UPLOADS,
  vid,
  videoResource,
  type VideoOptions,
} from '../../../../test/youtube'
import { storedYouTubeEntrySchema } from '../../schemas'
import {
  durationSeconds,
  kindByRule,
  languages,
  readChannel,
  readVideos,
  shapeOrReason,
  skipReason,
  tellKind,
  type ShortsList,
  type Video,
  type YouTubeConfig,
} from './videos'

const config: YouTubeConfig = {
  channelId: CHANNEL,
  cutoff: '2025-08-04T12:00:00Z',
  defaultLang: 'tr',
}
const channel = readChannel(channelAnswer(), CHANNEL)!

function read(options: VideoOptions): Video {
  const { videos, unreadable } = readVideos([videoResource(options)])
  expect(unreadable).toEqual([])
  return videos.get(options.id)!
}

/** Every Short published after the year 2000 is known: these ones. */
const shortsList = (...ids: string[]): ShortsList => ({
  ids: new Set(ids),
  coveredFrom: Date.parse('2000-01-01T00:00:00Z'),
})

function shaped(options: VideoOptions, shorts: ShortsList | null = shortsList()) {
  const result = shapeOrReason(read(options), channel, shorts, config)
  if ('reason' in result) throw new Error(result.reason)
  return result
}

describe('reading the channel', () => {
  it('takes its name, handle, link by id, avatar, uploads and Shorts list', () => {
    expect(channel).toEqual({
      author: {
        name: 'Test Person',
        handle: '@testperson',
        url: `https://www.youtube.com/channel/${CHANNEL}`,
        avatar: avatarAt(240),
      },
      uploads: UPLOADS,
      shorts: SHORTS,
      avatarUnusable: false,
    })
  })

  it('is not there for another channel or an empty answer', () => {
    expect(readChannel(channelAnswer({ id: OTHER_CHANNEL }), CHANNEL)).toBeNull()
    expect(readChannel({ items: [] }, CHANNEL)).toBeNull()
    expect(readChannel({}, CHANNEL)).toBeNull()
    expect(readChannel('nonsense', CHANNEL)).toBeNull()
  })

  it('goes without an avatar it cannot copy, and without a handle uses the name', () => {
    const odd = channelAnswer({
      snippet: {
        title: 'Test Person',
        thumbnails: { medium: { url: 'https://example.com/avatar.jpg' } },
      },
    })
    expect(readChannel(odd, CHANNEL)).toMatchObject({
      author: { handle: 'Test Person', avatar: null },
      avatarUnusable: true,
    })
    const none = channelAnswer({ snippet: { title: 'Test Person' } })
    expect(readChannel(none, CHANNEL)).toMatchObject({
      author: { avatar: null },
      avatarUnusable: false,
    })
  })
})

describe('reading a video', () => {
  it('reports a video it cannot read, and reads the rest', () => {
    const { videos, unreadable } = readVideos([
      videoResource({ id: vid('good') }),
      { id: vid('bad'), snippet: {} },
      'nonsense',
    ])
    expect([...videos.keys()]).toEqual([vid('good')])
    expect(unreadable).toHaveLength(2)
    expect(unreadable[0]!.uri).toBe(`https://www.youtube.com/watch?v=${vid('bad')}`)
    expect(unreadable[0]!.reason).toMatch(/^The video cannot be read at snippet/)
    expect(unreadable[1]!.uri).toBeNull()
  })

  it('reads counts written as strings, and a like count that is hidden as none', () => {
    expect(read({ id: vid('n'), views: '15579', likes: null }).statistics).toEqual({
      viewCount: 15579,
    })
  })

  it('reads YouTube’s durations', () => {
    expect(durationSeconds('PT45S')).toBe(45)
    expect(durationSeconds('PT1M5S')).toBe(65)
    expect(durationSeconds('PT15M')).toBe(900)
    expect(durationSeconds('PT1H2M3S')).toBe(3723)
    expect(durationSeconds('P1DT2H')).toBe(93_600)
    expect(durationSeconds('PT0S')).toBe(0)
    for (const bad of ['', 'P', 'PT', '45', 'PT1.5S', 'P1W', 'PT-1S'])
      expect(durationSeconds(bad), bad).toBeNull()
  })
})

describe('choosing', () => {
  it('takes a public, finished upload of the channel since the cut-off', () => {
    expect(skipReason(read({ id: vid('ok') }), config)).toBeNull()
  })

  it('leaves out each kind of upload that is not ready or not the owner’s to show', () => {
    const cases: [VideoOptions, string][] = [
      [{ id: vid('o'), channelId: OTHER_CHANNEL }, 'other-channel'],
      [{ id: vid('c'), publishedAt: '2025-08-04T11:59:59Z' }, 'before-cutoff'],
      [{ id: vid('p'), privacy: 'private' }, 'not-public'],
      [{ id: vid('u'), privacy: 'unlisted' }, 'not-public'],
      [{ id: vid('r'), upload: 'uploaded' }, 'not-ready'],
      [{ id: vid('f'), upload: 'failed' }, 'not-ready'],
      [{ id: vid('l'), live: 'live' }, 'live'],
      [{ id: vid('s'), live: 'upcoming', duration: 'P0D' }, 'upcoming'],
      [{ id: vid('a'), ytRating: 'ytAgeRestricted' }, 'age-restricted'],
      [{ id: vid('k'), madeForKids: true }, 'made-for-kids'],
      [{ id: vid('e'), embeddable: false }, 'not-embeddable'],
    ]
    for (const [options, reason] of cases)
      expect(skipReason(read(options), config), reason).toBe(reason)
  })

  it('takes everything without a cut-off', () => {
    const old = read({ id: vid('old'), publishedAt: '2013-01-01T00:00:00Z' })
    expect(skipReason(old, { ...config, cutoff: null })).toBeNull()
  })
})

describe('Short or video', () => {
  it('follows YouTube’s list of Shorts where it reaches', () => {
    const short = read({ id: vid('sh'), duration: 'PT9M', player: [1000, 563] })
    const video = read({ id: vid('vi'), duration: 'PT30S', player: [563, 1000] })
    const list = shortsList(vid('sh'))
    expect(tellKind(short, 540, list)).toEqual({ kind: 'short', byRule: false })
    expect(tellKind(video, 30, list)).toEqual({ kind: 'video', byRule: false })
  })

  it('falls back to the rule beyond the list’s reach, or without it', () => {
    const list: ShortsList = { ids: new Set(), coveredFrom: Date.parse('2026-01-01T00:00:00Z') }
    const old = read({ id: vid('old'), publishedAt: '2025-12-31T00:00:00Z', player: [563, 1000] })
    expect(tellKind(old, 30, list)).toEqual({ kind: 'short', byRule: true })
    // Published exactly where the list stops: the next page might hold it.
    const edge = read({ id: vid('edge'), publishedAt: '2026-01-01T00:00:00Z', player: [563, 1000] })
    expect(tellKind(edge, 30, list)).toEqual({ kind: 'short', byRule: true })
    expect(tellKind(old, 30, null)).toEqual({ kind: 'short', byRule: true })
  })

  it('calls three minutes or less, not wider than high, a Short', () => {
    expect(kindByRule(180, { width: 563, height: 1000 })).toBe('short')
    expect(kindByRule(181, { width: 563, height: 1000 })).toBe('video')
    expect(kindByRule(30, { width: 1000, height: 1000 })).toBe('short')
    expect(kindByRule(30, { width: 1000, height: 563 })).toBe('video')
    // Without the player's shape, the length alone decides.
    expect(kindByRule(30, undefined)).toBe('short')
    expect(kindByRule(30, { width: 1000 })).toBe('short')
  })
})

describe('the language', () => {
  it('is the title’s language, then the spoken one, and the trail follows it', () => {
    expect(languages(read({ id: vid('a'), defaultLanguage: 'en' }), 'tr')).toEqual({
      lang: 'en',
      locales: ['en'],
    })
    expect(
      languages(read({ id: vid('b'), defaultLanguage: 'tr', defaultAudioLanguage: 'en' }), 'en')
    ).toEqual({ lang: 'tr', locales: ['tr'] })
    expect(languages(read({ id: vid('c'), defaultAudioLanguage: 'en-US' }), 'tr')).toEqual({
      lang: 'en-US',
      locales: ['en'],
    })
  })

  it('goes to the default trail when YouTube names none, or none the site has', () => {
    expect(languages(read({ id: vid('d') }), 'tr')).toEqual({ locales: ['tr'] })
    expect(languages(read({ id: vid('e'), defaultLanguage: 'de' }), 'en')).toEqual({
      lang: 'de',
      locales: ['en'],
    })
    for (const tag of ['zxx', 'und', 'Not a tag'])
      expect(languages(read({ id: vid('f'), defaultLanguage: tag }), 'en'), tag).toEqual({
        locales: ['en'],
      })
  })
})

describe('shaping', () => {
  it('makes a video an item with what its card shows and nothing more', () => {
    const { item, byRule } = shaped({
      id: vid('video'),
      title: '  A trip in four minutes #travel ',
      description: 'Where we went.',
      defaultLanguage: 'en',
      publishedAt: '2026-11-30T10:00:00.000+03:00',
      views: '736',
      likes: '12',
    })
    expect(byRule).toBe(false)
    expect(item).toEqual({
      externalId: vid('video'),
      occurredAt: '2026-11-30T07:00:00.000Z',
      url: `https://www.youtube.com/watch?v=${vid('video')}`,
      lang: 'en',
      locales: ['en'],
      size: '2x1',
      payload: {
        videoId: vid('video'),
        kind: 'video',
        title: 'A trip in four minutes #travel',
        description: 'Where we went.',
        channel: channel.author,
        thumbnail: {
          src: `https://i.ytimg.com/vi/${vid('video')}/maxresdefault.jpg`,
          width: 1280,
          height: 720,
          alt: '',
        },
        frame: null,
        durationSeconds: 242,
        stats: { views: 736, likes: 12 },
      },
    })
    expect(
      storedYouTubeEntrySchema.safeParse({
        ...item,
        source: 'youtube',
        id: `youtube:${item.externalId}`,
        href: item.url,
      }).success
    ).toBe(true)
  })

  it('gives a Short its vertical frame, its own link and its size', () => {
    const { item } = shaped(
      { id: vid('short'), duration: 'PT41S', player: [563, 1000] },
      shortsList(vid('short'))
    )
    expect(item.url).toBe(`https://www.youtube.com/shorts/${vid('short')}`)
    expect(item.size).toBe('2x2')
    expect(item.payload.kind).toBe('short')
    expect(item.payload.frame).toEqual({
      src: `https://i.ytimg.com/vi/${vid('short')}/oardefault.jpg`,
      alt: '',
    })
    expect(item.incomplete).toBeUndefined()
  })

  it('marks a Short or video told by the rule, so a sync keeps what is stored', () => {
    const { item, byRule } = shaped(
      { id: vid('rule'), duration: 'PT41S', player: [563, 1000] },
      null
    )
    expect(byRule).toBe(true)
    expect(item.payload.kind).toBe('short')
    expect(item.incomplete).toEqual(['kind'])
  })

  it('takes the largest thumbnail the API names, at YouTube’s address for it', () => {
    const sd = shaped({ id: vid('sd'), thumbnails: ['default', 'medium', 'high', 'standard'] })
    expect(sd.item.payload.thumbnail).toMatchObject({
      src: `https://i.ytimg.com/vi/${vid('sd')}/sddefault.jpg`,
      width: 640,
      height: 480,
    })
    const none = shaped({ id: vid('none'), thumbnails: [] })
    expect(none.item.payload.thumbnail).toEqual({
      src: `https://i.ytimg.com/vi/${vid('none')}/hqdefault.jpg`,
      alt: '',
    })
  })

  it('cuts the description to what a card shows, between characters', () => {
    const long = `${'Çok uzun bir açıklama 🎬 '.repeat(40)}`
    const { item } = shaped({ id: vid('long'), description: long })
    expect(item.payload.description.length).toBeLessThanOrEqual(300)
    expect(item.payload.description.endsWith('…')).toBe(true)
    expect(long.startsWith(item.payload.description.slice(0, -1))).toBe(true)
    expect(item.payload.description).not.toMatch(/\uD83C$/)
  })

  it('counts nothing for a hidden like count', () => {
    const { item } = shaped({ id: vid('nolike'), views: '0', likes: null })
    expect(item.payload.stats).toEqual({ views: 0, likes: 0 })
  })

  it('reports a video it cannot shape, without throwing', () => {
    const noTime = shapeOrReason(read({ id: vid('t'), publishedAt: 'soon' }), channel, null, config)
    expect(noTime).toEqual({ reason: 'It has no publication time' })
    const noLength = shapeOrReason(read({ id: vid('d'), duration: 'PT0S' }), channel, null, config)
    expect(noLength).toEqual({ reason: 'It has no duration' })
    const noTitle = shapeOrReason(read({ id: vid('n'), title: '   ' }), channel, null, config)
    expect(noTitle).toEqual({
      reason: expect.stringMatching(/^The video cannot be read at payload\.title/),
    })
  })
})
