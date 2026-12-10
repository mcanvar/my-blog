import type { NextRequest } from 'next/server'
import { itemIdSchema } from '@/lib/admin/timeline-input'
import { getAdminSession } from '@/lib/auth/admin'
import { adminRepository } from '@/lib/data/admin'
import { getDataSource } from '@/lib/data/source'
import { remoteMedia } from '@/lib/trail/copies'
import { fetchSourceImage } from '@/lib/trail/sources/bluesky/fetch-image'
import { MEDIA_KEY_PATTERN } from '@/lib/trail/sources/bluesky/urls'

/*
 * One image of one item, fetched by the server from Bluesky (whose image hosts do not let a
 * browser on this site read their pixels) and handed to the admin's browser, which copies it to
 * the site. It takes an item and the key of one of its images, never an address, and the browser
 * asks for one image at a time: the account's Lambda concurrency is low and the public site shares
 * it (see amplify/backend.ts).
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

/** Bluesky's image hosts, or with fixtures their stand-in, so nothing leaves the machine. */
async function upstream(): Promise<typeof fetch> {
  if (getDataSource() === 'fixtures')
    return (await import('@/lib/data/fixtures/bluesky-cdn')).fixtureBlueskyCdn
  return fetch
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
    !MEDIA_KEY_PATTERN.test(key[0]!)
  )
    return refuse(400, 'Ask for one image of one item.')

  const stored = await (await adminRepository()).getTrailItem(id.data)
  if (!stored) return refuse(404, 'This item no longer exists.')
  const { media, refused } = remoteMedia(stored.entry)
  if (refused.length > 0)
    return refuse(409, 'An image of this item is at an address the site does not copy from.')
  const image = media.find((m) => m.key === key[0])
  if (!image) return refuse(404, 'This item has no such image.')

  const result = await fetchSourceImage(image, await upstream())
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
