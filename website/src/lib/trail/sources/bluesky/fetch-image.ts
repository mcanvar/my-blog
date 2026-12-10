import type { MediaRole, RemoteMedia } from '../../copies'
import { failImage, fetchImage, type SourceImage } from '../../fetch-image'
import { blueskyMediaKey, isBlueskyMedia, type BlueskyMediaKind } from './urls'

export {
  MAX_REDIRECTS,
  SOURCE_IMAGE_MAX_BYTES,
  SOURCE_IMAGE_TIMEOUT_MS,
  type SourceImage,
} from '../../fetch-image'

/*
 * The server's only way to Bluesky's images: one image of one item, at the address the item holds,
 * which has one of the exact shapes the adapter accepts. Nothing a request says is fetched.
 */

const KINDS: Partial<Record<MediaRole, BlueskyMediaKind>> = {
  avatar: 'avatar',
  'quote-avatar': 'avatar',
  image: 'image',
  'link-thumb': 'thumb',
  'video-still': 'video-still',
}

/**
 * Where Bluesky may send a request on, by the kind of address it started at, as Bluesky answered
 * on 10 December 2026: cdn.bsky.app serves avatars, images and link-card images itself, and
 * video.bsky.app answers a still frame with a redirect to video.cdn.bsky.app, for the same DID and
 * blob. Anything else is refused.
 */
const REDIRECT_TARGETS: Record<BlueskyMediaKind, ((url: URL, key: string) => boolean)[]> = {
  avatar: [],
  image: [],
  thumb: [],
  'video-still': [
    (url, key) =>
      url.hostname === 'video.cdn.bsky.app' && url.pathname === `/hls/${key}/thumbnail.jpg`,
  ],
}

/**
 * The bytes of one remote image of an item, or why not in words the owner can act on: the exact
 * shape of the image's role, naming the blob it is recorded under, then the rules of `fetchImage`
 * with the redirect Bluesky's video stills take.
 */
export async function fetchSourceImage(
  media: Pick<RemoteMedia, 'key' | 'url' | 'role'>,
  fetchImpl: typeof fetch,
  options: { maxBytes?: number; timeoutMs?: number } = {}
): Promise<SourceImage> {
  const kind = KINDS[media.role]
  if (!kind || !isBlueskyMedia(kind, media.url) || blueskyMediaKey(media.url) !== media.key)
    return failImage(409, 'The image is at an address the site does not copy from.')
  const host = {
    name: 'Bluesky',
    redirect: (url: URL) => REDIRECT_TARGETS[kind].some((ok) => ok(url, media.key)),
  }
  const result = await fetchImage(media.url, host, fetchImpl, options)
  return 'gone' in result
    ? failImage(502, 'Bluesky no longer has this image; it may have been deleted there.')
    : result
}
