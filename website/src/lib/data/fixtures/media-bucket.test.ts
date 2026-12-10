import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MEDIA_CACHE_CONTROL } from '../../content/media'
import { acceptFixtureUpload, fixtureMediaBucket, fixtureMediaObject } from './media-bucket'

/* The fixtures' bucket takes an upload only as S3 would under the presigned POST's policy. */

const globals = globalThis as { __blogFixtureMedia?: unknown }
const PATH = '/media/trail/bluesky/2026/abc-rs-100x100.webp'

async function form(
  change: Record<string, string | null> = {},
  file: Blob | null = new Blob(['x'])
) {
  const { fields } = await fixtureMediaBucket.presign(PATH)
  const data = new FormData()
  for (const [name, value] of Object.entries({ ...fields, ...change }))
    if (value !== null) data.append(name, value)
  if (file) data.append('file', file)
  return data
}

beforeEach(() => {
  globals.__blogFixtureMedia = undefined
})
afterEach(() => {
  vi.useRealTimers()
})

describe('fixture media bucket', () => {
  it('stores an upload that keeps to its policy, with the cache header', async () => {
    const post = await fixtureMediaBucket.presign(PATH)
    expect(post.url).toBe('/admin/fixture-bucket')
    expect(post.fields).toMatchObject({
      key: PATH.slice(1),
      'Content-Type': 'image/webp',
      'Cache-Control': MEDIA_CACHE_CONTROL,
    })
    expect(await acceptFixtureUpload(await form({}, new Blob(['RIFF....WEBP'])))).toBeNull()
    expect(await fixtureMediaBucket.peek(PATH, 4)).toEqual({
      contentType: 'image/webp',
      cacheControl: MEDIA_CACHE_CONTROL,
      size: 12,
      head: new TextEncoder().encode('RIFF'),
    })
    expect((await fixtureMediaBucket.list('/media/trail/')).map((o) => o.path)).toEqual([PATH])
    await fixtureMediaBucket.remove([PATH])
    expect(fixtureMediaObject(PATH)).toBeNull()
  })

  it('refuses what S3 would refuse', async () => {
    const big = new Blob([new Uint8Array(10 * 1024 * 1024 + 1)])
    for (const [data, reason] of [
      [await form({ key: 'media/trail/bluesky/2026/other.webp' }), /key/],
      [await form({ key: 'media/../admin/x' }), /key/],
      [await form({ 'Content-Type': 'image/svg+xml' }), /Content-Type/],
      [await form({ 'Content-Type': null }), /Content-Type/],
      [await form({ 'Cache-Control': 'no-cache' }), /Cache-Control/],
      [await form({ Signature: 'f'.repeat(64) }), /SignatureDoesNotMatch/],
      [
        await form({
          Policy: Buffer.from(JSON.stringify({ key: 'media/x', expires: 9e15 })).toString(
            'base64url'
          ),
        }),
        /SignatureDoesNotMatch/,
      ],
      [await form({}, new Blob([])), /EntityTooLarge/],
      [await form({}, big), /EntityTooLarge/],
      [await form({}, null), /exactly one file/],
    ] as const) {
      expect(await acceptFixtureUpload(data)).toMatch(reason)
    }
    expect(fixtureMediaObject(PATH)).toBeNull()
  })

  it('refuses an upload after five minutes', async () => {
    const data = await form()
    vi.useFakeTimers({ now: Date.now() + 301_000 })
    expect(await acceptFixtureUpload(data)).toMatch(/expired/)
  })
})
