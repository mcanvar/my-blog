import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAdminSession } from '@/lib/auth/admin'
import { fixtureStore } from '@/lib/data/fixtures/store'
import { JPEG } from '@/test/webp'
import { GET } from './route'

/*
 * The route for a YouTube item's images: it takes an item and a key, finds the exact address the
 * item holds, and fetches nothing else. YouTube itself is the stubbed `fetch`.
 */

vi.mock('@/lib/auth/admin', () => ({ getAdminSession: vi.fn() }))
vi.mock('@/lib/data/admin', async () => ({
  adminRepository: async () =>
    (await import('@/lib/data/admin/fixture-repository')).fixtureRepository,
}))
vi.mock('@/lib/data/source', () => ({
  getDataSource: () => 'amplify',
  isFixtureAdminAllowed: () => false,
}))

const store = globalThis as { __blogFixtureStore?: unknown }
const requested: string[] = []
let answer: (url: string) => Response

const get = (query: Record<string, string>) =>
  GET(
    new NextRequest(
      `https://admin.example.test/admin/timeline/source-image?${new URLSearchParams(query)}`
    )
  )
const jpeg = () => new Response(new Uint8Array(JPEG), { headers: { 'content-type': 'image/jpeg' } })

beforeEach(() => {
  store.__blogFixtureStore = undefined
  requested.length = 0
  vi.mocked(getAdminSession).mockResolvedValue({ sub: 'admin', email: 'admin@example.test' })
  answer = jpeg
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

describe('the source image of a YouTube item', () => {
  it('fetches the frame, the thumbnail of the other kind of card, and the avatar, as inert images', async () => {
    for (const [key, url] of [
      ['shortRemote/frame', 'https://i.ytimg.com/vi/shortRemote/oardefault.jpg'],
      ['shortRemote/thumbnail', 'https://i.ytimg.com/vi/shortRemote/maxresdefault.jpg'],
      [
        'avatar/fixturechannelavatar00',
        'https://yt3.ggpht.com/fixturechannelavatar00=s240-c-k-c0x00ffffff-no-rj',
      ],
    ] as const) {
      requested.length = 0
      const response = await get({ item: 'youtube:shortRemote', key })
      expect(response.status, key).toBe(200)
      expect(requested).toEqual([url])
      expect(response.headers.get('content-type')).toBe('image/jpeg')
      expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
  })

  it('answers with the thumbnail when YouTube has no frame for the Short', async () => {
    answer = (url) =>
      url.endsWith('/oardefault.jpg') ? new Response(null, { status: 404 }) : jpeg()
    const response = await get({ item: 'youtube:shortRemote', key: 'shortRemote/frame' })
    expect(response.status).toBe(200)
    expect(requested).toEqual([
      'https://i.ytimg.com/vi/shortRemote/oardefault.jpg',
      'https://i.ytimg.com/vi/shortRemote/maxresdefault.jpg',
    ])
    answer = () => new Response(null, { status: 404 })
    const gone = await get({ item: 'youtube:shortRemote', key: 'shortRemote/frame' })
    expect(gone.status).toBe(502)
    expect(await gone.text()).toBe(
      'YouTube no longer has this image; the video may have been deleted or made private there.'
    )
  })

  it('refuses a key of another item, of another channel’s avatar, or junk, and asks YouTube nothing', async () => {
    for (const [query, status] of [
      [{ item: 'youtube:shortRemote', key: 'videoRemote/thumbnail' }, 404],
      [{ item: 'youtube:shortRemote', key: 'avatar/someoneelseavatar000' }, 404],
      [{ item: 'youtube:shortRemote', key: 'shortRemote/frame/../x' }, 400],
      [{ item: 'youtube:shortRemote', key: 'https://i.ytimg.com/vi/x/oardefault.jpg' }, 400],
      [{ item: 'youtube:nothing0000', key: 'nothing0000/frame' }, 404],
    ] as const) {
      const response = await get(query)
      expect(response.status, JSON.stringify(query)).toBe(status)
    }
    expect(requested).toEqual([])
  })

  it('refuses an item whose stored picture is at an address the site does not copy from', async () => {
    const item = fixtureStore().trail.find((i) => i.id === 'youtube:shortRemote')!
    ;(item.entry.payload as { thumbnail: { src: string } }).thumbnail.src =
      'https://evil.example/x.jpg'
    const response = await get({ item: item.id, key: 'shortRemote/frame' })
    expect(response.status).toBe(409)
    expect(requested).toEqual([])
  })
})
