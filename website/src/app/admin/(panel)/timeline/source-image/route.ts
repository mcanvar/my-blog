import type { NextRequest } from 'next/server'
import { itemIdSchema } from '@/lib/admin/timeline-input'
import { getAdminSession } from '@/lib/auth/admin'
import { adminRepository } from '@/lib/data/admin'
import { getDataSource } from '@/lib/data/source'
import { copyableMedia, isCopyKey } from '@/lib/trail/copies'
import { fetchSourceImage } from '@/lib/trail/sources/bluesky/fetch-image'
import { fetchYouTubeImage } from '@/lib/trail/sources/youtube/fetch-image'

/*
 * One image of one item, fetched by the server from its source and handed to the admin's browser,
 * which copies it to the site: Bluesky's image hosts do not let a browser on this site read their
 * pixels, and YouTube's take the same checked way so that every copy does. It takes an item and
 * the key of one of its images, never an address, and the browser asks for one image at a time:
 * the account's Lambda concurrency is low and the public site shares it (see amplify/backend.ts).
 */

const PRIVATE = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

const refuse = (status: number, reason: string) =>
  new Response(reason, {
    status,
    headers: { ...PRIVATE, 'Content-Type': 'text/plain; charset=utf-8' },
  })

/** The sources' image hosts, or with fixtures their stand-ins, so nothing leaves the machine. */
async function upstream(): Promise<typeof fetch> {
  if (getDataSource() !== 'fixtures') return fetch
  const [{ fixtureBlueskyCdn }, { fixtureYouTubeImages }] = await Promise.all([
    import('@/lib/data/fixtures/bluesky-cdn'),
    import('@/lib/data/fixtures/youtube-images'),
  ])
  return (input, init) => {
    const host = new URL(input instanceof Request ? input.url : String(input)).host
    const youtube = /^(?:i\.ytimg|yt3\.ggpht|yt3\.googleusercontent)\.com$/.test(host)
    return (youtube ? fixtureYouTubeImages : fixtureBlueskyCdn)(input, init)
  }
}

export async function GET(request: NextRequest) {
  if (!(await getAdminSession())) return refuse(401, 'You are signed out. Sign in again.')

  const params = request.nextUrl.searchParams
  const [item, key] = [params.getAll('item'), params.getAll('key')]
  const id = itemIdSchema.safeParse(item[0])
  if (
    [...params.keys()].length !== 2 ||
    item.length !== 1 ||
    key.length !== 1 ||
    !id.success ||
    !isCopyKey(key[0])
  )
    return refuse(400, 'Ask for one image of one item.')

  const stored = await (await adminRepository()).getTrailItem(id.data)
  if (!stored) return refuse(404, 'This item no longer exists.')
  const media = copyableMedia(stored.entry)
  if (!media)
    return refuse(409, 'An image of this item is at an address the site does not copy from.')
  const image = media.find((m) => m.key === key[0])
  if (!image) return refuse(404, 'This item has no such image.')

  const fetchImage = stored.entry.source === 'youtube' ? fetchYouTubeImage : fetchSourceImage
  const result = await fetchImage(image, await upstream())
  if (!result.ok) {
    console.warn('source-image', stored.id, image.key, result.status)
    return refuse(result.status, result.reason)
  }
  return new Response(new Uint8Array(result.bytes), {
    headers: {
      ...PRIVATE,
      'Content-Type': result.type,
      'Content-Length': String(result.bytes.byteLength),
      'Content-Disposition': 'attachment; filename="source-image"',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}
