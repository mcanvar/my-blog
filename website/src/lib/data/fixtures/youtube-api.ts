import { YOUTUBE_API } from '../../trail/sources/youtube/pull'
import {
  channelAnswer,
  errorAnswer,
  playlistAnswer,
  videoResource,
  videosAnswer,
  type VideoOptions,
} from '../../../test/youtube'
import { FIXTURE_YOUTUBE_CHANNEL } from './trail/youtube'

/*
 * An invented YouTube channel and its uploads, served the way the YouTube Data API v3 serves
 * them, so that the channel lookup and "Sync now" run the real code against it with fixtures
 * (BLOG_DATA_SOURCE=fixtures): every title is made up, the pictures are drawn by
 * `youtube-images.ts`, and nothing leaves the machine. The channel is the real one's name and
 * handle under an invented id.
 *
 * Twelve uploads from 8 December 2026 back to May 2026. With a cut-off of 1 November 2026, nine
 * are after it: six come in (four Shorts, two videos), and three are left out (one the API no
 * longer returns, a premiere not out yet, one made for kids).
 */

/** What the fixture sync function has as its API key; `fixture-secrets` takes it away. */
export const FIXTURE_YOUTUBE_KEY = 'fixture'
export const FIXTURE_YOUTUBE_HANDLE = '@mcanvar'
export const FIXTURE_YOUTUBE_NAME = 'Mevlüt Canvar'
/** The channel's avatar, at YouTube's address for it (`youtube-images.ts` draws it). */
export const FIXTURE_YOUTUBE_AVATAR_PATH = 'fixturechannelavatar00'

const UPLOADS = `UU${FIXTURE_YOUTUBE_CHANNEL.slice(2)}`
const SHORTS = `UUSH${FIXTURE_YOUTUBE_CHANNEL.slice(2)}`
const avatar = (size: number) =>
  `https://yt3.ggpht.com/${FIXTURE_YOUTUBE_AVATAR_PATH}=s${size}-c-k-c0x00ffffff-no-rj`

interface Upload extends Omit<VideoOptions, 'channelId'> {
  id: string
  publishedAt: string
  short: boolean
  /** Listed as an upload, but the API returns no video for it (private, or deleted). */
  missing?: boolean
}

const SHORT = { duration: 'PT41S', player: [563, 1000] as [number, number] }

export const FIXTURE_UPLOADS: Upload[] = [
  {
    id: 'fxShortTr01',
    publishedAt: '2026-12-08T17:30:00Z',
    short: true,
    ...SHORT,
    title: 'Kar yağarken çay bahçesi, 40 saniye #kış',
    defaultAudioLanguage: 'tr',
    views: '2318',
    likes: '141',
  },
  {
    id: 'fxVideoEn01',
    publishedAt: '2026-12-06T09:00:00Z',
    short: false,
    duration: 'PT12M5S',
    title: 'Self-hosting a photo library on a mini PC: a year later',
    description:
      'What still runs, what I replaced, and what it costs a month. Chapters: 0:00 the box, 3:20 backups, 8:40 what broke.',
    defaultLanguage: 'en',
    views: '1904',
    likes: '87',
  },
  {
    // YouTube has no vertical frame for it: its copy is the middle of its thumbnail.
    id: 'fxShortNoFr',
    publishedAt: '2026-12-03T19:45:00Z',
    short: true,
    ...SHORT,
    title: 'The quietest street in the old town #walk',
    defaultLanguage: 'en',
    views: '612',
    likes: '25',
  },
  {
    id: 'fxPrivate01',
    publishedAt: '2026-11-30T08:00:00Z',
    short: false,
    missing: true,
  },
  {
    id: 'fxPremiere1',
    publishedAt: '2026-11-28T18:00:00Z',
    short: false,
    live: 'upcoming',
    title: 'Premiere: a winter in the high pastures',
    views: '0',
    likes: '0',
  },
  {
    id: 'fxKids00001',
    publishedAt: '2026-11-27T10:00:00Z',
    short: true,
    ...SHORT,
    madeForKids: true,
    title: 'Counting the boats',
  },
  {
    // No language from YouTube, and its likes hidden: the default trail, no like count.
    id: 'fxShortNoLa',
    publishedAt: '2026-11-24T07:10:00Z',
    short: true,
    ...SHORT,
    title: 'Sabah 07:10, iskele',
    views: '348',
    likes: null,
  },
  {
    // Its largest thumbnail is YouTube's 4:3 one, with bars above and below the picture.
    id: 'fxVideoTr01',
    publishedAt: '2026-11-18T15:00:00Z',
    short: false,
    duration: 'PT8M42S',
    thumbnails: ['default', 'medium', 'high'],
    title: 'Eski bir dizüstüne Linux kurmak: neler çalıştı, neler çalışmadı',
    description: 'On yıllık bir dizüstü, bir USB bellek ve bir öğleden sonra.',
    defaultLanguage: 'tr',
    views: '977',
    likes: '58',
  },
  {
    id: 'fxShortTr02',
    publishedAt: '2026-11-10T12:00:00Z',
    short: true,
    ...SHORT,
    title: 'Yağmurdan sonra sahil yolu #yürüyüş',
    defaultLanguage: 'tr',
    views: '1203',
    likes: '64',
  },
  {
    id: 'fxVideoOld1',
    publishedAt: '2026-10-20T16:00:00Z',
    short: false,
    duration: 'PT21M3S',
    title: 'A home server in a shoebox',
    defaultLanguage: 'en',
  },
  {
    id: 'fxShortOld1',
    publishedAt: '2026-09-02T06:00:00Z',
    short: true,
    ...SHORT,
    title: 'Sis, bir köpek ve bir patika',
    defaultLanguage: 'tr',
  },
  {
    id: 'fxVideoOld2',
    publishedAt: '2026-05-15T11:00:00Z',
    short: false,
    duration: 'PT6M48S',
    title: 'Kablosuz mikrofonun yazılımını güncellemek',
    defaultLanguage: 'tr',
  },
]

const PAGE = 50

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A playlist page by page: the page token is where the page starts. */
function playlist(entries: Upload[], token: string | null) {
  const start = token && /^at-\d+$/.test(token) ? Number(token.slice(3)) : 0
  const page = entries.slice(start, start + PAGE)
  const next = start + PAGE < entries.length ? `at-${start + PAGE}` : undefined
  return playlistAnswer(
    page.map((upload) => [upload.id, upload.missing ? null : upload.publishedAt]),
    next
  )
}

function resource({ short: _short, missing: _missing, ...upload }: Upload) {
  return videoResource({
    ...upload,
    channelId: FIXTURE_YOUTUBE_CHANNEL,
    description: upload.description ?? '',
  })
}

function channel() {
  return channelAnswer({
    id: FIXTURE_YOUTUBE_CHANNEL,
    snippet: {
      title: FIXTURE_YOUTUBE_NAME,
      description: 'Kısa videolar ve uzun anlatımlar.',
      customUrl: FIXTURE_YOUTUBE_HANDLE,
      publishedAt: '2014-03-09T10:00:00Z',
      thumbnails: {
        default: { url: avatar(88), width: 88, height: 88 },
        medium: { url: avatar(240), width: 240, height: 240 },
        high: { url: avatar(800), width: 800, height: 800 },
      },
    },
    contentDetails: { relatedPlaylists: { likes: '', uploads: UPLOADS } },
  })
}

/** The API, as far as the lookup and the sync use it, for the invented channel and its key. */
export const fixtureYouTubeApi: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (!url.href.startsWith(`${YOUTUBE_API}/`)) return json({ error: 'NotFound' }, 404)
  const key = new Headers(init?.headers).get('x-goog-api-key')
  if (key !== FIXTURE_YOUTUBE_KEY || url.searchParams.has('key'))
    return json(
      errorAnswer(400, 'badRequest', 'API key not valid. Please pass a valid API key.'),
      400
    )
  const params = url.searchParams
  switch (url.pathname.slice(new URL(YOUTUBE_API).pathname.length)) {
    case '/channels': {
      const handle = params.get('forHandle')?.toLowerCase()
      const found =
        params.get('id') === FIXTURE_YOUTUBE_CHANNEL || handle === FIXTURE_YOUTUBE_HANDLE
      return json(found ? channel() : { kind: 'youtube#channelListResponse', pageInfo: {} })
    }
    case '/playlistItems': {
      const list = params.get('playlistId')
      const token = params.get('pageToken')
      if (list === UPLOADS) return json(playlist(FIXTURE_UPLOADS, token))
      if (list === SHORTS)
        return json(
          playlist(
            FIXTURE_UPLOADS.filter((upload) => upload.short),
            token
          )
        )
      return json(errorAnswer(404, 'playlistNotFound', 'The playlist cannot be found.'), 404)
    }
    case '/videos': {
      const ids = (params.get('id') ?? '').split(',')
      return json(
        videosAnswer(
          ...FIXTURE_UPLOADS.filter((upload) => ids.includes(upload.id) && !upload.missing).map(
            resource
          )
        )
      )
    }
  }
  return json(errorAnswer(404, 'notFound', 'Not found.'), 404)
}
