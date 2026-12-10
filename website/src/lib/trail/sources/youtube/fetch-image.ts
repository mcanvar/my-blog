import type { MediaRole, RemoteMedia } from '../../copies'
import { failImage, fetchImage, SOURCE_IMAGE_TIMEOUT_MS, type SourceImage } from '../../fetch-image'
import { isYouTubeMedia, youtubeMediaKey, youtubeMediaVideo, type YouTubeMediaKind } from './urls'

/*
 * The server's only way to YouTube's images: one image of one item, at the address the item
 * holds, which has one of the exact shapes the adapter accepts. Nothing a request says is fetched.
 */

const KINDS: Partial<Record<MediaRole, YouTubeMediaKind>> = {
  avatar: 'avatar',
  thumbnail: 'thumbnail',
  frame: 'frame',
}

const GONE =
  'YouTube no longer has this image; the video may have been deleted or made private there.'
const LEAST_TIME_MS = 1_000

/**
 * Where YouTube may send a request on, by the kind of address it started at: nowhere for a video's
 * pictures (i.ytimg.com answered each one asked for itself, or with 404, on 10 December 2026), and
 * from an avatar only to the same avatar on YouTube's other avatar host.
 */
function host(kind: YouTubeMediaKind, key: string) {
  return {
    name: 'YouTube',
    redirect: (url: URL) =>
      kind === 'avatar' && isYouTubeMedia('avatar', url.href) && youtubeMediaKey(url.href) === key,
  }
}

const accepts = (kind: YouTubeMediaKind | undefined, url: string, key: string) =>
  !!kind && isYouTubeMedia(kind, url) && youtubeMediaKey(url) === key

/**
 * The bytes of one remote image of a YouTube item, or why not in words the owner can act on: the
 * exact shape of the image's role, naming the key it is recorded under, then the rules of
 * `fetchImage`. A Short's frame YouTube has none of is its thumbnail instead, of the same video,
 * within the same deadline: the browser copies the middle of it, under the frame's key.
 */
export async function fetchYouTubeImage(
  media: Pick<RemoteMedia, 'key' | 'url' | 'role' | 'fallback'>,
  fetchImpl: typeof fetch,
  { maxBytes, timeoutMs = SOURCE_IMAGE_TIMEOUT_MS }: { maxBytes?: number; timeoutMs?: number } = {}
): Promise<SourceImage> {
  const kind = KINDS[media.role]
  if (!accepts(kind, media.url, media.key))
    return failImage(409, 'The image is at an address the site does not copy from.')
  const started = Date.now()
  const result = await fetchImage(media.url, host(kind!, media.key), fetchImpl, {
    maxBytes,
    timeoutMs,
  })
  if (!('gone' in result)) return result

  const { fallback } = media
  const fallbackKey = youtubeMediaKey(fallback)
  if (
    media.role === 'frame' &&
    fallback &&
    fallbackKey &&
    accepts('thumbnail', fallback, fallbackKey) &&
    youtubeMediaVideo(fallback) === youtubeMediaVideo(media.url)
  ) {
    const left = timeoutMs - (Date.now() - started)
    if (left < LEAST_TIME_MS)
      return failImage(
        504,
        `YouTube did not answer within ${timeoutMs / 1000} seconds. Try again later.`
      )
    const thumbnail = await fetchImage(fallback, host('thumbnail', fallbackKey), fetchImpl, {
      maxBytes,
      timeoutMs: left,
    })
    if (!('gone' in thumbnail)) return thumbnail
  }
  return failImage(502, GONE)
}
