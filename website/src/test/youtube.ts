/*
 * An invented channel and invented answers in the shapes of the YouTube Data API v3, for tests.
 * They point at nothing; titles are made up. Ids are plain words, never anything that looks like
 * a key.
 */

export const CHANNEL = 'UCtestchanneltestchannel'
export const OTHER_CHANNEL = 'UCotherchannelotherchann'
export const UPLOADS = `UU${CHANNEL.slice(2)}`
export const SHORTS = `UUSH${CHANNEL.slice(2)}`
export const AVATAR_PATH = 'testchannelavatarpath00'
export const avatarAt = (size: number) =>
  `https://yt3.ggpht.com/${AVATAR_PATH}=s${size}-c-k-c0x00ffffff-no-rj`

/** An eleven-character video id made of a word, for readable tests: `vid('a')` is `aaaaaaaaaaa`. */
export const vid = (name: string) => name.padEnd(11, name.at(-1)).slice(0, 11)

export function channelAnswer(extra: Record<string, unknown> = {}) {
  return {
    kind: 'youtube#channelListResponse',
    etag: 'etag',
    pageInfo: { totalResults: 1, resultsPerPage: 1 },
    items: [
      {
        kind: 'youtube#channel',
        etag: 'etag',
        id: CHANNEL,
        snippet: {
          title: 'Test Person',
          description: 'A channel for tests.',
          customUrl: '@testperson',
          publishedAt: '2013-05-01T10:00:00Z',
          thumbnails: {
            default: { url: avatarAt(88), width: 88, height: 88 },
            medium: { url: avatarAt(240), width: 240, height: 240 },
            high: { url: avatarAt(800), width: 800, height: 800 },
          },
          localized: { title: 'Test Person', description: 'A channel for tests.' },
          country: 'TR',
        },
        contentDetails: { relatedPlaylists: { likes: '', uploads: UPLOADS } },
        ...extra,
      },
    ],
  }
}

/** A page of a playlist: each entry a video and when it was published (null for a private one). */
export function playlistAnswer(
  entries: [id: string, publishedAt: string | null][],
  nextPageToken?: string
) {
  return {
    kind: 'youtube#playlistItemListResponse',
    etag: 'etag',
    ...(nextPageToken ? { nextPageToken } : {}),
    pageInfo: { totalResults: 100, resultsPerPage: 50 },
    items: entries.map(([videoId, publishedAt]) => ({
      kind: 'youtube#playlistItem',
      etag: 'etag',
      id: `item-${videoId}`,
      contentDetails: { videoId, ...(publishedAt ? { videoPublishedAt: publishedAt } : {}) },
    })),
  }
}

export interface VideoOptions {
  id: string
  publishedAt?: string
  channelId?: string
  title?: string
  description?: string
  duration?: string
  /** The shape of YouTube's player for it, `[width, height]`; none when the API gives none. */
  player?: [number, number] | null
  thumbnails?: string[]
  defaultLanguage?: string
  defaultAudioLanguage?: string
  live?: 'none' | 'live' | 'upcoming'
  privacy?: string
  upload?: string
  embeddable?: boolean
  madeForKids?: boolean
  ytRating?: string
  views?: string
  likes?: string | null
}

const SIZES: Record<string, [number, number, string]> = {
  default: [120, 90, 'default'],
  medium: [320, 180, 'mqdefault'],
  high: [480, 360, 'hqdefault'],
  standard: [640, 480, 'sddefault'],
  maxres: [1280, 720, 'maxresdefault'],
}

/** A video as `videos.list` returns it with the parts the adapter asks for. */
export function videoResource({
  id,
  publishedAt = '2026-11-30T10:00:00Z',
  channelId = CHANNEL,
  title = 'A video for tests',
  description = 'What happens in it.',
  duration = 'PT4M2S',
  player = [1000, 563],
  thumbnails = ['default', 'medium', 'high', 'standard', 'maxres'],
  defaultLanguage,
  defaultAudioLanguage,
  live = 'none',
  privacy = 'public',
  upload = 'processed',
  embeddable = true,
  madeForKids = false,
  ytRating,
  views = '1234',
  likes = '56',
}: VideoOptions) {
  return {
    kind: 'youtube#video',
    etag: 'etag',
    id,
    snippet: {
      publishedAt,
      channelId,
      title,
      description,
      thumbnails: Object.fromEntries(
        thumbnails.map((key) => {
          const [width, height, name] = SIZES[key]!
          return [key, { url: `https://i.ytimg.com/vi/${id}/${name}.jpg`, width, height }]
        })
      ),
      channelTitle: 'Test Person',
      tags: ['test'],
      categoryId: '22',
      liveBroadcastContent: live,
      ...(defaultLanguage ? { defaultLanguage } : {}),
      ...(defaultAudioLanguage ? { defaultAudioLanguage } : {}),
      localized: { title, description },
    },
    contentDetails: {
      duration,
      dimension: '2d',
      definition: 'hd',
      caption: 'false',
      licensedContent: false,
      contentRating: ytRating ? { ytRating } : {},
      projection: 'rectangular',
    },
    status: {
      uploadStatus: upload,
      privacyStatus: privacy,
      license: 'youtube',
      embeddable,
      publicStatsViewable: true,
      madeForKids,
    },
    statistics: {
      viewCount: views,
      ...(likes === null ? {} : { likeCount: likes }),
      favoriteCount: '0',
      commentCount: '3',
    },
    ...(player
      ? {
          player: {
            embedHtml: `<iframe width="${player[0]}" height="${player[1]}" src="//www.youtube.com/embed/${id}"></iframe>`,
            embedWidth: String(player[0]),
            embedHeight: String(player[1]),
          },
        }
      : {}),
  }
}

export function videosAnswer(...videos: unknown[]) {
  return {
    kind: 'youtube#videoListResponse',
    etag: 'etag',
    items: videos,
    pageInfo: { totalResults: videos.length, resultsPerPage: videos.length },
  }
}

/** An error answer as Google's APIs give it. */
export function errorAnswer(code: number, reason: string, message: string, status?: string) {
  return {
    error: {
      code,
      message,
      errors: [{ message, domain: 'youtube.api', reason }],
      ...(status ? { status } : {}),
    },
  }
}
