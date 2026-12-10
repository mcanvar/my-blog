import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAdminSession } from '@/lib/auth/admin'
import { fixtureStore } from '@/lib/data/fixtures/store'
import { remoteMedia } from '@/lib/trail/copies'
import type { TrailItem } from '@/lib/trail/item'
import { JPEG, PNG, bytes } from '@/test/webp'
import { GET } from './route'

/*
 * The route a signed-in admin's browser asks for the bytes of one remote image of one item. The
 * tests are what an attacker would try: make the server fetch something else, read something it
 * should not, or get active content served from the site's own origin.
 */

vi.mock('@/lib/auth/admin', () => ({ getAdminSession: vi.fn() }))
vi.mock('@/lib/data/admin', async () => ({
  adminRepository: async () =>
    (await import('@/lib/data/admin/fixture-repository')).fixtureRepository,
}))
// Bluesky itself, not the fixtures' stand-in: the stubbed `fetch` below answers for it.
vi.mock('@/lib/data/source', () => ({
  getDataSource: () => 'amplify',
  isFixtureAdminAllowed: () => false,
}))

const store = globalThis as { __blogFixtureStore?: unknown }
const requested: string[] = []
let answer: (url: string) => Response

const item = (id: string): TrailItem => fixtureStore().trail.find((i) => i.id === id)!
const media = (id: string) => remoteMedia(item(id).entry).media
const IMAGE_POST = 'bluesky:3m7eremoteim2'
const VIDEO_POST = 'bluesky:3m7tvideotxt2'

function get(query: string | Record<string, string>) {
  const search = typeof query === 'string' ? query : new URLSearchParams(query).toString()
  return GET(new NextRequest(`https://admin.example.test/admin/timeline/source-image?${search}`))
}
const image = () => media(IMAGE_POST).find((m) => m.role === 'image')!

beforeEach(() => {
  store.__blogFixtureStore = undefined
  requested.length = 0
  vi.mocked(getAdminSession).mockResolvedValue({ sub: 'admin', email: 'admin@example.test' })
  answer = () =>
    new Response(new Uint8Array(JPEG), {
      headers: {
        'content-type': 'image/jpeg',
        'set-cookie': 'tracker=1',
        server: 'BunnyCDN',
        'access-control-allow-origin': '*',
        'content-disposition': 'inline; filename="x.html"',
        'cache-control': 'public, max-age=604800',
        link: '<https://evil.example/>; rel=preload',
      },
    })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input)
      requested.push(url)
      return answer(url)
    })
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the source-image route', () => {
  it('answers one image of one item, as an inert private image without upstream headers', async () => {
    const response = await get({ item: IMAGE_POST, key: image().key })
    expect(response.status).toBe(200)
    expect(requested).toEqual([image().url])
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(JPEG)
    expect(Object.fromEntries(response.headers)).toEqual({
      'cache-control': 'private, no-store',
      'content-disposition': 'attachment; filename="source-image"',
      'content-length': String(JPEG.byteLength),
      'content-security-policy': "default-src 'none'; sandbox",
      'content-type': 'image/jpeg',
      'cross-origin-resource-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    })
  })

  it('names the type by the bytes, not by what Bluesky said', async () => {
    answer = () =>
      new Response(new Uint8Array(PNG), { headers: { 'content-type': 'application/octet-stream' } })
    const response = await get({ item: IMAGE_POST, key: image().key })
    expect(response.headers.get('content-type')).toBe('image/png')
  })

  it('follows a video still’s redirect to Bluesky’s video CDN', async () => {
    const still = media(VIDEO_POST).find((m) => m.role === 'video-still')!
    answer = (url) =>
      url.startsWith('https://video.bsky.app/')
        ? new Response(null, {
            status: 302,
            headers: { location: `https://video.cdn.bsky.app/hls/${still.key}/thumbnail.jpg` },
          })
        : new Response(new Uint8Array(JPEG), {
            headers: { 'content-type': 'application/octet-stream' },
          })
    const response = await get({ item: VIDEO_POST, key: still.key })
    expect(response.status).toBe(200)
    expect(requested).toEqual([
      still.url,
      `https://video.cdn.bsky.app/hls/${still.key}/thumbnail.jpg`,
    ])
  })

  it('answers nobody but the admin, and fetches nothing for them', async () => {
    vi.mocked(getAdminSession).mockResolvedValue(null)
    const response = await get({ item: IMAGE_POST, key: image().key })
    expect(response.status).toBe(401)
    expect(await response.text()).toBe('You are signed out. Sign in again.')
    expect(requested).toEqual([])
  })

  it('takes an item and a key, never an address, and nothing else', async () => {
    const key = image().key
    for (const query of [
      '',
      `item=${IMAGE_POST}`,
      `key=${key}`,
      `item=${IMAGE_POST}&key=${key}&url=https://169.254.169.254/`,
      `item=${IMAGE_POST}&key=${key}&key=${key}`,
      `item=${IMAGE_POST}&item=${VIDEO_POST}&key=${key}`,
      `item=${IMAGE_POST}&key=${encodeURIComponent(image().url)}`,
      `item=${IMAGE_POST}&key=https://evil.example/x.jpg`,
      `item=${IMAGE_POST}&key=${encodeURIComponent(`${key}/../../x`)}`,
      `item=${IMAGE_POST}&key=`,
      `item=&key=${key}`,
      `item=${'x'.repeat(301)}&key=${key}`,
      `url=${encodeURIComponent(image().url)}`,
    ]) {
      const response = await get(query)
      expect(response.status, query).toBe(400)
      expect(await response.text()).toBe('Ask for one image of one item.')
    }
    expect(requested).toEqual([])
  })

  it('refuses an item that does not exist, and a key the item does not have', async () => {
    const missing = await get({ item: 'bluesky:nothing', key: image().key })
    expect(missing.status).toBe(404)
    expect(await missing.text()).toBe('This item no longer exists.')
    // A key of another item: the server never fetches another item's image through this one.
    const still = media(VIDEO_POST).find((m) => m.role === 'video-still')!
    const other = await get({ item: IMAGE_POST, key: still.key })
    expect(other.status).toBe(404)
    expect(await other.text()).toBe('This item has no such image.')
    expect(requested).toEqual([])
  })

  it('fetches nothing for an item with an image at an address the site does not copy from', async () => {
    const stored = item(IMAGE_POST)
    if (stored.entry.source !== 'bluesky') throw new Error('Not Bluesky')
    stored.entry.payload.images[0]!.src = 'https://169.254.169.254/latest/meta-data/'
    const response = await get({ item: IMAGE_POST, key: media(IMAGE_POST)[0]!.key })
    expect(response.status).toBe(409)
    expect(requested).toEqual([])
  })

  it('serves no SVG, HTML or script, whatever Bluesky sends, and repeats none of it', async () => {
    for (const [body, type] of [
      [bytes('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'image/svg+xml'],
      [bytes('<script>alert(document.cookie)</script>'), 'text/html'],
      [bytes('<script>alert(document.cookie)</script>'), 'image/jpeg'],
    ] as const) {
      answer = () => new Response(new Uint8Array(body), { headers: { 'content-type': type } })
      const response = await get({ item: IMAGE_POST, key: image().key })
      expect(response.status).toBe(415)
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
      expect(response.headers.get('x-content-type-options')).toBe('nosniff')
      expect(await response.text()).toBe('Bluesky did not send a JPEG, PNG, WebP or GIF image.')
    }
  })

  it('says why, in words, when Bluesky cannot give the image', async () => {
    answer = () => new Response('<html>not found</html>', { status: 404 })
    const response = await get({ item: IMAGE_POST, key: image().key })
    expect(response.status).toBe(502)
    expect(await response.text()).toBe(
      'Bluesky no longer has this image; it may have been deleted there.'
    )
  })
})
