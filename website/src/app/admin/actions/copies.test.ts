import { revalidatePath, updateTag } from 'next/cache'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/lib/auth/admin'
import { fixtureRepository } from '@/lib/data/admin/fixture-repository'
import { acceptFixtureUpload, fixtureMediaBucket } from '@/lib/data/fixtures/media-bucket'
import { fixtureStore } from '@/lib/data/fixtures/store'
import { MEDIA_CACHE_CONTROL } from '@/lib/content/media'
import { mediaBucket } from '@/lib/media/bucket'
import { remoteMedia, type RemoteMedia } from '@/lib/trail/copies'
import { copyPlan } from '@/lib/trail/copy-files'
import type { TrailItem } from '@/lib/trail/item'
import { webpHeader } from '@/test/webp'
import { presignCopiesAction, recordCopiesAction, type CopyTarget } from './copies'

vi.mock('next/cache', async (original) => ({
  ...(await original<typeof import('next/cache')>()),
  revalidatePath: vi.fn(),
  updateTag: vi.fn(),
}))
vi.mock('@/lib/auth/admin', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/data/admin', () => ({ adminRepository: async () => fixtureRepository }))
vi.mock('@/lib/media/bucket', async () => {
  const { fixtureMediaBucket } = await import('@/lib/data/fixtures/media-bucket')
  return { mediaBucket: vi.fn(async () => fixtureMediaBucket) }
})

const globals = globalThis as { __blogFixtureStore?: unknown; __blogFixtureMedia?: unknown }
const ID = 'bluesky:3m7eremoteim2'
const item = (id = ID): TrailItem => fixtureStore().trail.find((i) => i.id === id)!
const media = (role: RemoteMedia['role'], id = ID) =>
  remoteMedia(item(id).entry).media.find((m) => m.role === role)!
const IMAGE = { width: 2000, height: 1500 }
const AVATAR = { width: 128, height: 128 }

/** What the browser does with a presigned POST: one WebP file of the planned width. */
async function upload(target: CopyTarget, size: { width: number; height: number }) {
  if (target.present) return
  for (const post of target.uploads) {
    const form = new FormData()
    for (const [name, value] of Object.entries(post.fields)) form.append(name, value)
    const height = Math.round((size.height * post.width) / size.width)
    const file = new Uint8Array(2048)
    file.set(webpHeader.lossy(post.width, height))
    form.append('file', new Blob([file]))
    expect(await acceptFixtureUpload(form)).toBeNull()
  }
}

async function presign(images: { key: string; width: number; height: number }[], id = ID) {
  const result = await presignCopiesAction(id, images)
  if (!result.ok) throw new Error(result.error)
  return result.images
}

/** Presigned and uploaded as the browser would; the copies to report. */
async function copied(...entries: [RemoteMedia, { width: number; height: number }][]) {
  const targets = await presign(entries.map(([m, size]) => ({ key: m.key, ...size })))
  for (const [i, target] of targets.entries()) await upload(target, entries[i]![1])
  return targets.map(({ key, path }) => ({ key, path }))
}

beforeEach(() => {
  globals.__blogFixtureStore = undefined
  globals.__blogFixtureMedia = undefined
  vi.mocked(requireAdmin).mockResolvedValue({ sub: 'admin', email: 'admin@example.test' })
  vi.mocked(mediaBucket).mockClear()
  vi.mocked(revalidatePath).mockClear()
  vi.mocked(updateTag).mockClear()
  vi.spyOn(fixtureRepository, 'updateTrailItem').mockClear()
})

describe('presigning copies', () => {
  it('names every file itself and allows exactly those, WebP, with the cache header', async () => {
    const [image, avatar] = await presign([
      { key: media('image').key, ...IMAGE },
      { key: media('avatar').key, ...AVATAR },
    ])
    const plan = copyPlan(item(), media('image'), IMAGE)!
    expect(image).toMatchObject({ key: media('image').key, path: plan.path, present: false })
    if (image!.present || avatar!.present) throw new Error('Nothing is on the site yet')
    expect(image!.uploads.map(({ path, width }) => ({ path, width }))).toEqual(plan.files)
    for (const post of [...image!.uploads, ...avatar!.uploads]) {
      expect(post.fields).toMatchObject({
        key: post.path.slice(1),
        'Content-Type': 'image/webp',
        'Cache-Control': MEDIA_CACHE_CONTROL,
      })
    }
    expect(avatar!.uploads.map((u) => u.path)).toEqual([
      copyPlan(item(), media('avatar'), AVATAR)!.path,
    ])
    // One request for the bucket's credentials, whatever the number of files.
    expect(mediaBucket).toHaveBeenCalledTimes(1)
  })

  it('uploads nothing for an image already on the site: the avatar another item copied', async () => {
    const reported = await copied([media('avatar'), AVATAR])
    const other = 'bluesky:3m7tvideotxt2'
    expect(media('avatar', other).key).toBe(media('avatar').key)
    const [avatar] = await presign([{ key: media('avatar', other).key, ...AVATAR }], other)
    expect(avatar).toEqual({ key: media('avatar').key, path: reported[0]!.path, present: true })
  })

  it('refuses keys the item does not need copied, and sizes the site does not copy at', async () => {
    const image = media('image').key
    const avatar = media('avatar').key
    const still = media('video-still', 'bluesky:3m7tvideotxt2').key
    for (const images of [
      [],
      [{ key: still, ...IMAGE }],
      [{ key: 'https://cdn.bsky.app/img/x', ...IMAGE }],
      [{ key: `${image}/../x`, ...IMAGE }],
      [
        { key: image, ...IMAGE },
        { key: image, ...IMAGE },
      ],
      [{ key: image, width: 2001, height: 1500 }],
      [{ key: image, width: 4, height: 3 }],
      [{ key: image, width: 2000.5, height: 1500 }],
      [{ key: image, width: '2000', height: 1500 }],
      [{ key: avatar, width: 256, height: 256 }],
      [{ key: image, ...IMAGE, path: '/media/2026/cover-rs-2000x1500.webp' }],
      Array.from({ length: 13 }, () => ({ key: image, ...IMAGE })),
    ]) {
      const result = await presignCopiesAction(ID, images as never)
      expect(result.ok, JSON.stringify(images).slice(0, 120)).toBe(false)
    }
    await copied([media('avatar'), AVATAR])
    await recordCopiesAction(
      ID,
      [{ key: avatar, path: copyPlan(item(), media('avatar'), AVATAR)!.path }],
      null
    )
    expect(await presignCopiesAction(ID, [{ key: avatar, ...AVATAR }])).toEqual({
      ok: false,
      error: 'An image is already copied or not part of this item. Reload.',
    })
    expect(await presignCopiesAction('bluesky:nothing', [{ key: image, ...IMAGE }])).toEqual({
      ok: false,
      error: 'This item no longer exists.',
    })
  })

  it('asks for an admin before anything else', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('NEXT_REDIRECT'))
    await expect(presignCopiesAction(ID, [{ key: media('image').key, ...IMAGE }])).rejects.toThrow()
    await expect(recordCopiesAction(ID, [], {})).rejects.toThrow()
    expect(mediaBucket).not.toHaveBeenCalled()
  })
})

describe('recording copies', () => {
  it('records the copies and approves the item in one update, with the owner’s other changes', async () => {
    const reported = await copied([media('image'), IMAGE], [media('avatar'), AVATAR])
    vi.mocked(mediaBucket).mockClear()
    expect(await recordCopiesAction(ID, reported, { size: '2x2' })).toEqual({
      ok: true,
      approved: true,
      recorded: 2,
    })
    expect(fixtureRepository.updateTrailItem).toHaveBeenCalledTimes(1)
    expect(fixtureRepository.updateTrailItem).toHaveBeenCalledWith(ID, {
      size: '2x2',
      status: 'APPROVED',
      copies: {
        [media('image').key]: { src: reported[0]!.path, ...IMAGE },
        [media('avatar').key]: { src: reported[1]!.path, ...AVATAR },
      },
    })
    expect(item()).toMatchObject({ status: 'APPROVED', entry: { size: '2x2' } })
    expect(updateTag).toHaveBeenCalledWith('trail')
    expect(revalidatePath).toHaveBeenCalledWith('/en')
    expect(mediaBucket).toHaveBeenCalledTimes(1)
  })

  it('records the copies without approving when asked only to copy', async () => {
    const reported = await copied([media('image'), IMAGE], [media('avatar'), AVATAR])
    expect(await recordCopiesAction(ID, reported, null)).toEqual({
      ok: true,
      approved: false,
      recorded: 2,
    })
    expect(item().status).toBe('PENDING')
    expect(Object.keys(item().copies!)).toHaveLength(2)
    expect(updateTag).not.toHaveBeenCalled()
  })

  it('does not approve when a copy fails its check, and records the ones that pass', async () => {
    const [image, avatar] = await copied([media('image'), IMAGE], [media('avatar'), AVATAR])
    // The browser says image 1 is copied, but the upload of a smaller copy never arrived.
    await fixtureMediaBucket.remove([image!.path.replace('.webp', '.w640.webp')])
    const result = await recordCopiesAction(ID, [image!, avatar!], {})
    expect(result).toEqual({
      ok: false,
      recorded: 1,
      error: 'Image 1: its 640-pixel copy is not on the site. Copy it again.',
    })
    expect(item().status).toBe('PENDING')
    expect(Object.keys(item().copies!)).toEqual([media('avatar').key])
  })

  it('trusts nothing the browser says about a copy', async () => {
    const [image, avatar] = await copied([media('image'), IMAGE], [media('avatar'), AVATAR])
    const still = media('video-still', 'bluesky:3m7tvideotxt2')
    const lies = [
      // Another image's key with this path, and this image's key with another path.
      [{ key: still.key, path: image!.path }],
      [{ key: media('image').key, path: avatar!.path }],
      [{ key: media('image').key, path: image!.path.replace('2000x1500', '1000x750') }],
      [{ key: media('image').key, path: '/media/2026/cover-a1b2c3-rs-2000x1500.webp' }],
      [{ key: media('image').key, path: 'https://evil.example/x-rs-2000x1500.webp' }],
    ]
    // A true report with one lie in it approves nothing; what is true is recorded.
    expect(
      await recordCopiesAction(ID, [image!, avatar!, { key: still.key, path: image!.path }], {})
    ).toEqual({ ok: false, recorded: 2, error: 'A copy is of an image this item does not have.' })
    expect(item().status).toBe('PENDING')
    expect(Object.keys(item().copies!)).toHaveLength(2)
    globals.__blogFixtureStore = undefined
    for (const copies of lies) {
      const result = await recordCopiesAction(ID, copies, {})
      expect(result.ok, JSON.stringify(copies)).toBe(false)
      expect(item().status).toBe('PENDING')
      expect(item().copies).toBeUndefined()
    }
    for (const junk of [
      [{ key: media('image').key, path: image!.path, width: 1, height: 1 }],
      [{ key: media('image').key }],
      'everything',
    ]) {
      expect(await recordCopiesAction(ID, junk as never, {})).toMatchObject({ ok: false })
    }
    for (const approve of [{ status: 'APPROVED' }, { copies: {} }, { payload: {} }]) {
      expect(await recordCopiesAction(ID, [image!], approve as never)).toMatchObject({
        ok: false,
        recorded: 0,
      })
    }
    expect(item().copies).toBeUndefined()
  })

  it('lets the shared rules decide: an approval with an image still missing records the rest only', async () => {
    const reported = await copied([media('avatar'), AVATAR])
    expect(await recordCopiesAction(ID, reported, {})).toEqual({
      ok: false,
      recorded: 1,
      error: 'Not copied to the site yet: image 1. Copy it from Bluesky, then approve.',
    })
    expect(item().status).toBe('PENDING')
    expect(Object.keys(item().copies!)).toEqual([media('avatar').key])
  })

  it('never removes or replaces a recorded copy', async () => {
    const [avatar] = await copied([media('avatar'), AVATAR])
    await recordCopiesAction(ID, [avatar!], null)
    const before = structuredClone(item().copies)
    // The same image again under another (valid) path is ignored: the record keeps what it has.
    const [image] = await copied([media('image'), IMAGE])
    expect(
      await recordCopiesAction(ID, [image!, { key: media('avatar').key, path: image!.path }], null)
    ).toEqual({ ok: true, approved: false, recorded: 1 })
    expect(item().copies).toEqual({
      ...before,
      [media('image').key]: { src: image!.path, ...IMAGE },
    })
  })
})
