/*
 * The only remote addresses a YouTube item may hold: a video's thumbnail and a Short's vertical
 * frame on YouTube's image host, by the video's id, and a channel's avatar. Anything else is
 * refused, never fetched. A copy is recorded under a key that names the video and the image's
 * role (or the avatar's own path, without its size), so fresh data for the same video, which
 * may name another size of the same thumbnail, finds the copy again.
 *
 * Server and admin code only: a public page must not name these hosts.
 */

const VIDEO_ID = '[A-Za-z0-9_-]{11}'

/** A video's id, as the API returns it. */
export const VIDEO_ID_PATTERN = new RegExp(`^${VIDEO_ID}$`)

/** A channel's id, as the configuration names it and the API returns it. */
export const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/

/** The sizes of a thumbnail YouTube names in the API, smallest first. */
export const THUMBNAIL_NAMES = [
  'default',
  'mqdefault',
  'hqdefault',
  'sddefault',
  'maxresdefault',
] as const
export type ThumbnailName = (typeof THUMBNAIL_NAMES)[number]

export const YOUTUBE_MEDIA_KINDS = ['thumbnail', 'frame', 'avatar'] as const
/** A video's 16:9 thumbnail; a Short's vertical frame; a channel's avatar. */
export type YouTubeMediaKind = (typeof YOUTUBE_MEDIA_KINDS)[number]

const IMAGES = '^https://i\\.ytimg\\.com/vi/'
const AVATAR_PATH = '(?:ytc/)?[A-Za-z0-9_-]{16,300}'
const SHAPES: Record<YouTubeMediaKind, RegExp> = {
  thumbnail: new RegExp(`${IMAGES}(${VIDEO_ID})/(?:${THUMBNAIL_NAMES.join('|')})\\.jpg$`),
  // YouTube serves a Short's frame in its own shape under this name, and nothing for a video.
  frame: new RegExp(`${IMAGES}(${VIDEO_ID})/oardefault\\.jpg$`),
  avatar: new RegExp(
    `^https://yt3\\.(?:ggpht|googleusercontent)\\.com/(${AVATAR_PATH})=s\\d{2,4}-c-k-c0x00ffffff-no-rj(?:-mo)?$`
  ),
}

/** The key a copy is recorded under (see `youtubeMediaKey`): the video and role, or the avatar. */
export const YOUTUBE_KEY_PATTERN = new RegExp(
  `^(?:(${VIDEO_ID})/(thumbnail|frame)|avatar/(${AVATAR_PATH}))$`
)

/** True when `url` is exactly the shape of `kind`. */
export function isYouTubeMedia(kind: YouTubeMediaKind, url: unknown): url is string {
  return typeof url === 'string' && SHAPES[kind].test(url)
}

/** The shape `url` has, or null when it is none of them. */
export function youtubeMediaKind(url: unknown): YouTubeMediaKind | null {
  return YOUTUBE_MEDIA_KINDS.find((kind) => isYouTubeMedia(kind, url)) ?? null
}

/** The video an image of a video belongs to; null for an avatar or any other address. */
export function youtubeMediaVideo(url: unknown): string | null {
  const kind = youtubeMediaKind(url)
  if (kind !== 'thumbnail' && kind !== 'frame') return null
  return SHAPES[kind].exec(url as string)![1]!
}

/**
 * The key a copy is recorded under: `<video id>/thumbnail`, `<video id>/frame` or
 * `avatar/<path>`; null for any other address.
 */
export function youtubeMediaKey(url: unknown): string | null {
  const kind = youtubeMediaKind(url)
  if (!kind) return null
  const id = SHAPES[kind].exec(url as string)![1]!
  return kind === 'avatar' ? `avatar/${id}` : `${id}/${kind}`
}

/** A thumbnail of `name` for the video `id`. */
export const thumbnailUrl = (id: string, name: ThumbnailName) =>
  `https://i.ytimg.com/vi/${id}/${name}.jpg`

/** A Short's vertical frame, in its own shape (720×1280 for the Shorts read). */
export const frameUrl = (id: string) => `https://i.ytimg.com/vi/${id}/oardefault.jpg`

/** A channel by its id, so the link keeps working when the handle changes. */
export const channelUrl = (channelId: string) => `https://www.youtube.com/channel/${channelId}`
