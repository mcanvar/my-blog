import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/lib/auth/admin'
import { acceptFixtureUpload, fixtureMediaBucket } from '@/lib/data/fixtures/media-bucket'
import { mediaBucket } from '@/lib/media/bucket'
import { createUploadAction, deleteMediaAction, listMediaAction } from './media'

/*
 * Post uploads keep working as before over the bucket the trail copies use too; the copies stay
 * out of the media library.
 */

vi.mock('@/lib/auth/admin', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/media/bucket', async () => {
  const { fixtureMediaBucket } = await import('@/lib/data/fixtures/media-bucket')
  return { mediaBucket: vi.fn(async () => fixtureMediaBucket) }
})

const globals = globalThis as { __blogFixtureMedia?: unknown }

async function put(path: string) {
  const post = await fixtureMediaBucket.presign(path)
  const form = new FormData()
  for (const [name, value] of Object.entries(post.fields)) form.append(name, value)
  form.append('file', new Blob(['webp']))
  expect(await acceptFixtureUpload(form)).toBeNull()
}

beforeEach(() => {
  globals.__blogFixtureMedia = undefined
  vi.mocked(mediaBucket).mockClear()
  vi.mocked(requireAdmin).mockResolvedValue({ sub: 'admin', email: 'admin@example.test' })
})

describe('post image uploads', () => {
  it('presign the image and its responsive copies, named by the server, with one bucket', async () => {
    const result = await createUploadAction({ name: 'Kapak', width: 1600, height: 900 })
    if (!result.ok) throw new Error(result.error)
    expect(result.path).toMatch(/^\/media\/\d{4}\/kapak-[0-9a-f]{6}-rs-1600x900\.webp$/)
    expect(result.uploads.map(({ path, width }) => ({ path, width }))).toEqual([
      { path: result.path, width: 1600 },
      { path: result.path.replace('.webp', '.w640.webp'), width: 640 },
      { path: result.path.replace('.webp', '.w1200.webp'), width: 1200 },
    ])
    for (const upload of result.uploads) expect(upload.fields.key).toBe(upload.path.slice(1))
    expect(mediaBucket).toHaveBeenCalledTimes(1)
    expect(await createUploadAction({ name: 'x', width: 2001, height: 10 })).toEqual({
      ok: false,
      error: 'Images can be at most 2000 px wide.',
    })
  })

  it('list posts’ images in the library, not their responsive copies or trail copies', async () => {
    for (const path of [
      '/media/2026/kapak-a1b2c3-rs-1600x900.webp',
      '/media/2026/kapak-a1b2c3-rs-1600x900.w640.webp',
      '/media/trail/bluesky/2026/3m7eremoteim2-bafkreiabc-rs-2000x1500.webp',
      '/media/trail/bluesky/avatars/bafkreiabc-128x128.webp',
    ])
      await put(path)
    expect((await listMediaAction()).map((item) => item.path)).toEqual([
      '/media/2026/kapak-a1b2c3-rs-1600x900.webp',
    ])
  })

  it('delete a post image with its copies, and never a trail item’s image', async () => {
    await put('/media/2026/kapak-a1b2c3-rs-1600x900.webp')
    await put('/media/2026/kapak-a1b2c3-rs-1600x900.w640.webp')
    await put('/media/trail/bluesky/avatars/bafkreiabc-128x128.webp')
    expect(await deleteMediaAction('/media/2026/kapak-a1b2c3-rs-1600x900.webp')).toEqual({
      ok: true,
    })
    expect(await fixtureMediaBucket.list('/media/2026/')).toEqual([])
    expect(await deleteMediaAction('/media/trail/bluesky/avatars/bafkreiabc-128x128.webp')).toEqual(
      { ok: false, error: 'Images of trail items are deleted with their item, in the inbox.' }
    )
    expect(await fixtureMediaBucket.list('/media/trail/')).toHaveLength(1)
    expect(await deleteMediaAction('/media/../x')).toEqual({
      ok: false,
      error: 'Not a media file.',
    })
  })
})
