/*
 * The only remote addresses a Bluesky item may hold: the exact shapes the public API returns for
 * avatars, post images, link-card thumbnails and video stills. Anything else is refused, never
 * fetched. A copy is recorded under the blob the address points at, so the same image found again
 * under the same address (a later sync of the same post) finds its copy.
 */

const DID = 'did:plc:[a-z2-7]{24}'
const CID = 'bafkrei[a-z2-7]{52}'

/** An account's DID, as the configuration names it and the API returns it. */
export const DID_PATTERN = new RegExp(`^${DID}$`)

/** The key a copy is recorded under, `<did>/<cid>` (see `blueskyMediaKey`). */
export const MEDIA_KEY_PATTERN = new RegExp(`^(${DID})/(${CID})$`)

export const BLUESKY_MEDIA_KINDS = ['avatar', 'image', 'thumb', 'video-still'] as const
/** Avatar; post image (full size); link-card thumbnail; a video's still frame. */
export type BlueskyMediaKind = (typeof BLUESKY_MEDIA_KINDS)[number]

const CDN = '^https://cdn\\.bsky\\.app/img'
const SHAPES: Record<BlueskyMediaKind, RegExp> = {
  avatar: new RegExp(`${CDN}/avatar/plain/(${DID})/(${CID})$`),
  image: new RegExp(`${CDN}/feed_fullsize/plain/(${DID})/(${CID})$`),
  thumb: new RegExp(`${CDN}/feed_thumbnail/plain/(${DID})/(${CID})$`),
  // The video host percent-encodes the DID.
  'video-still': new RegExp(
    `^https://video\\.bsky\\.app/watch/(did%3Aplc%3A[a-z2-7]{24})/(${CID})/thumbnail\\.jpg$`
  ),
}

/** True when `url` is exactly the shape of `kind`. */
export function isBlueskyMedia(kind: BlueskyMediaKind, url: unknown): url is string {
  return typeof url === 'string' && SHAPES[kind].test(url)
}

/** The shape `url` has, or null when it is none of them. */
export function blueskyMediaKind(url: unknown): BlueskyMediaKind | null {
  return BLUESKY_MEDIA_KINDS.find((kind) => isBlueskyMedia(kind, url)) ?? null
}

/** The blob an accepted address points at, `<did>/<cid>`; null for any other address. */
export function blueskyMediaKey(url: unknown): string | null {
  const kind = blueskyMediaKind(url)
  const match = kind ? SHAPES[kind].exec(url as string) : null
  if (!match) return null
  return `${decodeURIComponent(match[1]!)}/${match[2]}`
}

/** The same post image at the size Bluesky shows in its feed: lighter, for the admin's preview. */
export function blueskyPreviewUrl(url: string): string {
  return isBlueskyMedia('image', url) ? url.replace('/feed_fullsize/', '/feed_thumbnail/') : url
}

export const profileUrl = (did: string) => `https://bsky.app/profile/${did}`

/** A post's address by DID, so it keeps working when the handle changes. */
export const postUrl = (did: string, rkey: string) => `${profileUrl(did)}/post/${rkey}`
