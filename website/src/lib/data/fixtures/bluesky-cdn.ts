import { landscapePng } from './png'
import { FIXTURE_GONE_BLOBS } from './trail/bluesky'

/*
 * Bluesky's image hosts as the server sees them, for copying images with fixtures: what they
 * answered on 10 December 2026, with made-up pictures (PNG, where Bluesky sends WebP and JPEG).
 * cdn.bsky.app serves avatars, images and link-card images itself; video.bsky.app answers a
 * video's still with a redirect to video.cdn.bsky.app, which sends it as
 * `application/octet-stream`. A blob in `FIXTURE_GONE_BLOBS` is deleted there: 404.
 */

const DID = 'did:plc:[a-z2-7]{24}'
const CID = 'bafkrei[a-z2-7]{52}'
const CDN = new RegExp(`^/img/(avatar|feed_fullsize|feed_thumbnail)/plain/(${DID})/(${CID})$`)
const WATCH = new RegExp(`^/watch/(did%3Aplc%3A[a-z2-7]{24})/(${CID})/thumbnail\\.jpg$`)
const HLS = new RegExp(`^/hls/(${DID})/(${CID})/thumbnail\\.jpg$`)

/** Pixel sizes like Bluesky's: avatars 1000 at most, full images, link-card images 1000 wide. */
const SIZES: Record<string, [number, number]> = {
  avatar: [400, 400],
  feed_fullsize: [2400, 1600],
  feed_thumbnail: [1000, 525],
  still: [1080, 1920],
}

const empty = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers: { 'cache-control': 'no-cache', ...headers } })

function image(cid: string, size: [number, number], type: string): Response {
  const bytes = landscapePng(size[0], size[1], cid)
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': type,
      'content-length': String(bytes.byteLength),
      'cache-control': 'public, max-age=604800',
    },
  })
}

export const fixtureBlueskyCdn: typeof fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.protocol !== 'https:' || url.search) return empty(400)
  if (url.host === 'cdn.bsky.app') {
    const match = CDN.exec(url.pathname)
    if (!match || FIXTURE_GONE_BLOBS.has(match[3]!)) return empty(404)
    return image(match[3]!, SIZES[match[1]!]!, 'image/png')
  }
  if (url.host === 'video.bsky.app') {
    const match = WATCH.exec(url.pathname)
    if (!match || FIXTURE_GONE_BLOBS.has(match[2]!)) {
      return new Response('video not found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=UTF-8' },
      })
    }
    const did = decodeURIComponent(match[1]!)
    return empty(302, {
      location: `https://video.cdn.bsky.app/hls/${did}/${match[2]}/thumbnail.jpg`,
    })
  }
  if (url.host === 'video.cdn.bsky.app') {
    const match = HLS.exec(url.pathname)
    if (!match) return empty(404)
    return image(match[2]!, SIZES.still!, 'application/octet-stream')
  }
  return empty(404)
}
