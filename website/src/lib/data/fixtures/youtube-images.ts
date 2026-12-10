import { landscapePng } from './png'

/*
 * YouTube's image hosts as the server sees them, for copying images with fixtures: what they
 * answered on 10 December 2026, with made-up pictures (PNG, where YouTube sends JPEG).
 * i.ytimg.com serves each thumbnail at its own size, a Short's vertical frame as `oardefault`,
 * and 404 for a frame a video or a Short without one does not have; yt3.ggpht.com serves an
 * avatar at the size its address names.
 */

const VIDEO_ID = '[A-Za-z0-9_-]{11}'
const THUMBNAIL = new RegExp(
  `^/vi/(${VIDEO_ID})/(default|mqdefault|hqdefault|sddefault|maxresdefault|oardefault)\\.jpg$`
)
const AVATAR = /^\/((?:ytc\/)?[A-Za-z0-9_-]{16,300})=s(\d{2,4})-c-k-c0x00ffffff-no-rj(?:-mo)?$/

const SIZES: Record<string, [number, number]> = {
  default: [120, 90],
  mqdefault: [320, 180],
  hqdefault: [480, 360],
  sddefault: [640, 480],
  maxresdefault: [1280, 720],
  oardefault: [720, 1280],
}

/** Shorts YouTube has a vertical frame for: the fixture items' and the fixture channel's. */
const hasFrame = (id: string) => /^(?:short|fxShort)/.test(id) && id !== 'fxShortNoFr'

const empty = (status: number) =>
  new Response(null, { status, headers: { 'cache-control': 'public, max-age=30' } })

function image([width, height]: [number, number], seed: string): Response {
  const bytes = landscapePng(width, height, seed)
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': 'image/png',
      'content-length': String(bytes.byteLength),
      'cache-control': 'public, max-age=7200',
      'access-control-allow-origin': '*',
    },
  })
}

export const fixtureYouTubeImages: typeof fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.protocol !== 'https:' || url.search) return empty(400)
  if (url.host === 'i.ytimg.com') {
    const match = THUMBNAIL.exec(url.pathname)
    if (!match) return empty(404)
    const [, id, name] = match
    if (name === 'oardefault' && !hasFrame(id!)) return empty(404)
    return image(SIZES[name!]!, `${id}-${name}`)
  }
  if (url.host === 'yt3.ggpht.com' || url.host === 'yt3.googleusercontent.com') {
    const match = AVATAR.exec(url.pathname)
    if (!match) return empty(400)
    const side = Number(match[2])
    return image([side, side], match[1]!)
  }
  return empty(404)
}
