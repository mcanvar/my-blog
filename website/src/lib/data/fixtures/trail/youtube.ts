import type { MediaCopies } from '../../../trail/copies'
import type {
  StoredImage,
  StoredYouTubeEntry,
  StoredYouTubePayload,
  TrailAuthor,
  TrailImage,
  YouTubeKind,
} from '../../../trail/entry'
import {
  channelUrl,
  frameUrl,
  thumbnailUrl,
  youtubeMediaKey,
} from '../../../trail/sources/youtube/urls'
import { videoUrl } from '../../../trail/youtube-links'
import type { Locale } from '../../../types'
import { scene, type SceneOptions } from '../scene'
import type { FixturePeople, FixtureTrailItem } from './types'

/*
 * YouTube Shorts and videos of the fixture trail. APPROVED items are on the public trails (and
 * counted by the e2e tests); add edge cases as PENDING: the card gallery shows them, the trails
 * never do. Titles and descriptions are invented.
 */

interface VideoFields {
  id: string
  kind: YouTubeKind
  occurredAt: string
  lang: string | null
  size: StoredYouTubeEntry['size']
  title: string
  description?: string
  channel: TrailAuthor
  thumbnail: StoredImage | null
  frame: StoredImage | null
  durationSeconds: number
  stats: StoredYouTubePayload['stats']
}

function video({ id, kind, occurredAt, lang, size, ...payload }: VideoFields): StoredYouTubeEntry {
  return {
    source: 'youtube',
    id: `youtube:${id}`,
    occurredAt,
    href: videoUrl(kind, id),
    ...(lang ? { lang } : {}),
    size,
    payload: { videoId: id, kind, description: '', ...payload },
  }
}

/** A Short's pictures drawn by the scene generator: its vertical frame and its 16:9 thumbnail. */
function pictures(seed: string, options: SceneOptions) {
  return {
    frame: scene(seed, { ...options, shape: 'tall' }),
    thumbnail: scene(seed, { ...options, shape: 'video' }),
  }
}

type EdgeCase = 'long' | 'plain' | 'quiet' | 'noAvatar' | 'bright'

/**
 * A title of about 100 characters with several hashtags and large counts; one without hashtags;
 * zero views and likes; a channel with no avatar and a long handle, seen once; and the brightest
 * poster the scenes can draw, under white text.
 */
function edgeCases(
  channel: TrailAuthor,
  locale: Locale,
  titles: Record<EdgeCase, string>
): FixtureTrailItem[] {
  const cases: Record<
    EdgeCase,
    Pick<VideoFields, 'occurredAt' | 'size' | 'channel' | 'durationSeconds' | 'stats'> &
      ReturnType<typeof pictures>
  > = {
    long: {
      occurredAt: '2026-09-12T05:40:00Z',
      size: '2x2',
      channel,
      ...pictures(`yt-edge-long-${locale}`, { mood: 'dawn', fog: true, locale }),
      durationSeconds: 58,
      stats: { views: 1_250_000, likes: 48_200 },
    },
    plain: {
      occurredAt: '2026-08-02T06:15:00Z',
      size: '1x2',
      channel,
      ...pictures(`yt-edge-plain-${locale}`, { mood: 'day', locale }),
      durationSeconds: 45,
      stats: { views: 3_400, likes: 210 },
    },
    quiet: {
      occurredAt: '2026-07-21T03:55:00Z',
      size: '2x2',
      channel,
      ...pictures(`yt-edge-quiet-${locale}`, { mood: 'dusk', locale }),
      durationSeconds: 20,
      stats: { views: 0, likes: 0 },
    },
    noAvatar: {
      occurredAt: '2026-06-30T11:00:00Z',
      size: '1x2',
      channel: { ...channel, handle: '@mevlutcanvar.outdoors', avatar: null },
      ...pictures(`yt-edge-noavatar-${locale}`, { mood: 'autumn', locale }),
      durationSeconds: 39,
      stats: { views: 1, likes: 1 },
    },
    bright: {
      occurredAt: '2026-05-18T08:30:00Z',
      size: '2x2',
      channel,
      ...pictures('yt-bright-b', { mood: 'mist', water: true, fog: true, locale }),
      durationSeconds: 15,
      stats: { views: 86_000, likes: 3_100 },
    },
  }
  const codes: Record<EdgeCase, string> = {
    long: 'Lg',
    plain: 'Pl',
    quiet: 'Qt',
    noAvatar: 'Na',
    bright: 'Br',
  }

  return (Object.keys(cases) as EdgeCase[]).map((key) => ({
    status: 'PENDING',
    locales: [locale],
    entry: video({
      id: `edge${codes[key]}${locale}000`,
      kind: 'short',
      lang: locale,
      title: titles[key],
      ...cases[key],
    }),
  }))
}

export function youtubeItems({ youtube: channel }: FixturePeople): FixtureTrailItem[] {
  return [
    // ---- Turkish trail
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: video({
        id: 'Fx7kQ2mPa1c',
        kind: 'short',
        occurredAt: '2026-10-30T16:05:00Z',
        lang: 'tr',
        size: '2x2',
        title: 'Bulut denizinin üstünde 30 saniye #yürüyüş',
        channel,
        ...pictures('yt-sea-of-clouds', { mood: 'mist', locale: 'tr' }),
        durationSeconds: 31,
        stats: { views: 1240, likes: 96 },
      }),
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: video({
        id: 'Hb3nR8sLw0e',
        kind: 'short',
        occurredAt: '2025-12-14T09:30:00Z',
        lang: 'tr',
        size: '1x2',
        title: 'Odun sobasında çay demlerken 45 saniye',
        channel,
        ...pictures('yt-tea', { mood: 'dawn', locale: 'tr' }),
        durationSeconds: 45,
        stats: { views: 3800, likes: 210 },
      }),
    },

    // ---- English trail
    {
      status: 'APPROVED',
      locales: ['en'],
      entry: video({
        id: 'Kd9tV4yUq6g',
        kind: 'short',
        occurredAt: '2026-10-30T16:10:00Z',
        lang: 'en',
        size: '2x2',
        title: '30 seconds above a sea of clouds #hiking',
        channel,
        ...pictures('yt-sea-of-clouds-en', { mood: 'mist' }),
        durationSeconds: 30,
        stats: { views: 860, likes: 71 },
      }),
    },
    {
      status: 'APPROVED',
      locales: ['en'],
      entry: video({
        id: 'enVideoSite',
        kind: 'video',
        occurredAt: '2025-06-08T17:00:00Z',
        lang: 'en',
        size: '2x1',
        title: 'Rebuilding the blog: a horizontal homepage in one afternoon',
        description:
          'How the trail on mcanvar.dev works: two rows, cards packed by size, years as mile markers. Chapters: 0:00 the idea, 2:10 the grid, 7:45 packing cards, 12:30 what is next.',
        channel,
        thumbnail: scene('yt-video-en', { shape: 'video', mood: 'day', water: true }),
        frame: null,
        durationSeconds: 15 * 60 + 2,
        stats: { views: 2_310, likes: 148 },
      }),
    },

    // ---- Edge cases for the card gallery
    ...edgeCases(channel, 'tr', {
      long: 'Kaçkarlar’da sisin içinden geçip bulutların üstüne çıktığımız o sabah #yürüyüş #kaçkar #doğa #rize',
      plain: 'Yaylada sabah: kuşlar, inekler ve bir termos çay',
      quiet: 'Kimsenin izlemediği bir gün doğumu #şafak',
      noAvatar: 'Ayder’den Avusor’a giden patika, baştan sona',
      bright: 'Sisin en açık hali #sis',
    }),
    ...edgeCases(channel, 'en', {
      long: 'The morning we walked up through the fog and came out above the clouds #hiking #kackar #nature #rize',
      plain: 'Morning on the plateau: birds, cows and a flask of tea',
      quiet: 'A sunrise nobody watched #dawn',
      noAvatar: 'The trail from Ayder to Avusor, start to finish',
      bright: 'Fog at its brightest #fog',
    }),

    // ---- Never public
    {
      status: 'HIDDEN',
      locales: ['tr', 'en'],
      entry: video({
        id: 'Zq1hiddenAa',
        kind: 'short',
        occurredAt: '2026-06-10T12:00:00Z',
        lang: 'en',
        size: '2x2',
        title: 'Hidden Short: must never reach a trail',
        channel,
        ...pictures('yt-hidden', { mood: 'night' }),
        durationSeconds: 12,
        stats: { views: 0, likes: 0 },
      }),
    },
    ...realShapes(channel),
  ]
}

/*
 * Items in the shapes the adapter writes for real uploads: the channel by its id, and pictures
 * not copied to the site yet, at YouTube's own addresses. The channel id, the video ids and the
 * avatar are invented, so the addresses point at nothing; the admin previews them from there,
 * the trails never show them.
 */

/** The fixture trail's YouTube channel. */
export const FIXTURE_YOUTUBE_CHANNEL = 'UCfixturechannelmcanvar1'
const AVATAR = 'https://yt3.ggpht.com/fixturechannelavatar00=s240-c-k-c0x00ffffff-no-rj'

/** Copies as a later step would record them: drawn by the scene generator. */
function copiesOf(copies: [string, TrailImage][]): MediaCopies {
  return Object.fromEntries(
    copies.map(([url, { src, width, height }]) => [youtubeMediaKey(url)!, { src, width, height }])
  )
}

/** A video's thumbnail as the API names it: its largest, with its size. */
const remoteThumbnail = (id: string): StoredImage => ({
  src: thumbnailUrl(id, 'maxresdefault'),
  width: 1280,
  height: 720,
  alt: '',
})
/** A Short's frame: its size is known once it is copied. */
const remoteFrame = (id: string): StoredImage => ({ src: frameUrl(id), alt: '' })

function realShapes(site: TrailAuthor): FixtureTrailItem[] {
  const channel: TrailAuthor = {
    name: site.name,
    handle: '@mcanvar',
    url: channelUrl(FIXTURE_YOUTUBE_CHANNEL),
    avatar: AVATAR,
  }
  const avatarCopy: [string, TrailImage] = [
    AVATAR,
    scene('yt-copied-avatar', { shape: 'square', mood: 'dawn' }),
  ]
  const remote = (id: string, kind: YouTubeKind) => ({
    thumbnail: remoteThumbnail(id),
    frame: kind === 'short' ? remoteFrame(id) : null,
  })

  return [
    {
      // A Short whose avatar and frame are copied to the site: on the English trail.
      status: 'APPROVED',
      locales: ['en'],
      entry: video({
        id: 'shortCopied',
        kind: 'short',
        occurredAt: '2025-09-20T18:12:00Z',
        lang: 'en',
        size: '2x2',
        title: 'Paddle boarding at sunset, no music needed #sup #fethiye',
        description: 'Fethiye, a calm evening and a borrowed board.',
        channel,
        ...remote('shortCopied', 'short'),
        durationSeconds: 41,
        stats: { views: 1_206, likes: 37 },
      }),
      copies: copiesOf([
        avatarCopy,
        [frameUrl('shortCopied'), scene('yt-copied-frame', { shape: 'tall', mood: 'dusk' })],
      ]),
    },
    {
      // A video whose avatar and thumbnail are copied to the site: on the Turkish trail.
      status: 'APPROVED',
      locales: ['tr'],
      entry: video({
        id: 'videoCopied',
        kind: 'video',
        occurredAt: '2025-11-11T12:36:00Z',
        lang: 'tr',
        size: '2x1',
        title: 'Kablosuz mikrofonun yazılımını güncellemek: adım adım',
        description:
          'Telefon uygulaması güncellemeyi bulamayınca bilgisayardan nasıl yaptığımı anlatıyorum. Gerekenler: USB-C kablo, en az yüzde elli şarj ve on dakika.',
        channel,
        ...remote('videoCopied', 'video'),
        durationSeconds: 6 * 60 + 48,
        stats: { views: 736, likes: 12 },
      }),
      copies: copiesOf([
        avatarCopy,
        [
          thumbnailUrl('videoCopied', 'maxresdefault'),
          scene('yt-copied-thumb', { shape: 'video', mood: 'autumn', locale: 'tr' }),
        ],
      ]),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: video({
        id: 'shortRemote',
        kind: 'short',
        occurredAt: '2026-11-19T14:22:00Z',
        lang: 'tr',
        size: '2x2',
        title: 'Kargo kapıya gelince olanlar #kargo',
        channel,
        ...remote('shortRemote', 'short'),
        durationSeconds: 27,
        stats: { views: 153, likes: 9 },
      }),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: video({
        id: 'videoRemote',
        kind: 'video',
        occurredAt: '2026-11-16T09:00:00Z',
        lang: 'en-US',
        size: '2x1',
        title: 'Moving a home server from a memory card to an SSD',
        description:
          'Same server, ten times faster boot. What I backed up, what broke, and the one setting that made it work.',
        channel,
        ...remote('videoRemote', 'video'),
        durationSeconds: 21 * 60 + 5,
        stats: { views: 2_284, likes: 64 },
      }),
    },
    {
      // No language from YouTube: it goes to the source's default trail.
      status: 'PENDING',
      locales: ['tr'],
      entry: video({
        id: 'videoNoLang',
        kind: 'video',
        occurredAt: '2026-11-09T10:59:00Z',
        lang: null,
        size: '2x1',
        title: 'C2C – Delta (cover, one take)',
        channel,
        ...remote('videoNoLang', 'video'),
        durationSeconds: 4 * 60 + 2,
        stats: { views: 33, likes: 2 },
      }),
    },
    {
      // Nobody has liked it yet: no count shows.
      status: 'PENDING',
      locales: ['en'],
      entry: video({
        id: 'shortNoLike',
        kind: 'short',
        occurredAt: '2026-10-27T21:48:00Z',
        lang: 'en',
        size: '1x2',
        title: 'The printer was caught dancing #3dprinting',
        channel,
        ...remote('shortNoLike', 'short'),
        durationSeconds: 14,
        stats: { views: 74, likes: 0 },
      }),
    },
    {
      // YouTube's longest titles are 100 characters.
      status: 'PENDING',
      locales: ['tr'],
      entry: video({
        id: 'videoLongTt',
        kind: 'video',
        occurredAt: '2026-05-04T07:00:31Z',
        lang: 'tr',
        size: '2x2',
        title:
          'Islak bir merhaba: yağmurlu bir pazar sabahı sahil yolundan Lara’ya, oradan da eve dönüş #motovlog',
        description:
          'Yağmur başlayınca dönmek yerine devam ettik. Kask içi ses kaydı biraz rüzgârlı, kusura bakmayın.\n\nEkipman: kask kamerası, harici mikrofon.',
        channel,
        ...remote('videoLongTt', 'video'),
        durationSeconds: 1 * 3600 + 2 * 60 + 3,
        stats: { views: 41, likes: 3 },
      }),
    },
    {
      // A Short with no vertical frame (a video the owner calls a Short): its thumbnail stands in.
      status: 'PENDING',
      locales: ['en'],
      entry: video({
        id: 'shortNoFram',
        kind: 'short',
        occurredAt: '2026-06-02T11:56:00Z',
        lang: 'en',
        size: '2x2',
        title: 'A carpet cleaner, before and after #cleaning',
        channel,
        thumbnail: scene('yt-no-frame', { shape: 'video', mood: 'day' }),
        frame: null,
        durationSeconds: 58,
        stats: { views: 8_544, likes: 120 },
      }),
    },
  ]
}
