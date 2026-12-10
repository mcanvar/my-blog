import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/lib/auth/admin'
import { fixtureRepository } from '@/lib/data/admin/fixture-repository'
import { acceptFixtureUpload, fixtureMediaBucket } from '@/lib/data/fixtures/media-bucket'
import { fixtureStore } from '@/lib/data/fixtures/store'
import { forgetExternalEntries } from '@/lib/data/public'
import { copyableMedia, type RemoteMedia } from '@/lib/trail/copies'
import { publicEntry, type TrailItem } from '@/lib/trail/item'
import { webpHeader } from '@/test/webp'
import { presignCopiesAction, recordCopiesAction, type CopyTarget } from './copies'
import { deleteTrailItemAction } from './timeline'

/* Copying a YouTube item's images, the way Bluesky's are copied: named, presigned and checked. */

vi.mock('@/lib/data/public', async (original) => ({
  ...(await original<typeof import('@/lib/data/public')>()),
  forgetExternalEntries: vi.fn(),
}))
vi.mock('@/lib/auth/admin', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/data/admin', () => ({ adminRepository: async () => fixtureRepository }))
vi.mock('@/lib/media/bucket', async () => {
  const { fixtureMediaBucket } = await import('@/lib/data/fixtures/media-bucket')
  return { mediaBucket: vi.fn(async () => fixtureMediaBucket) }
})

const globals = globalThis as { __blogFixtureStore?: unknown; __blogFixtureMedia?: unknown }
const SHORT = 'youtube:shortRemote' // pending, nothing copied
const APPROVED = 'youtube:shortCopied' // approved on the English trail, avatar and frame copied
const item = (id: string): TrailItem => fixtureStore().trail.find((i) => i.id === id)!
const media = (role: RemoteMedia['role'], id = SHORT) =>
  copyableMedia(item(id).entry)!.find((m) => m.role === role)!
const FRAME = { width: 720, height: 1280 }
const THUMB = { width: 1280, height: 720 }
const AVATAR = { width: 128, height: 128 }

async function upload(target: CopyTarget, size: { width: number; height: number }) {
  if (target.present) return
  for (const post of target.uploads) {
    const form = new FormData()
    for (const [name, value] of Object.entries(post.fields)) form.append(name, value)
    const file = new Uint8Array(2048)
    file.set(webpHeader.lossy(post.width, Math.round((size.height * post.width) / size.width)))
    form.append('file', new Blob([file]))
    expect(await acceptFixtureUpload(form)).toBeNull()
  }
}

async function copied(id: string, ...entries: [RemoteMedia, { width: number; height: number }][]) {
  const result = await presignCopiesAction(
    id,
    entries.map(([m, size]) => ({ key: m.key, ...size }))
  )
  if (!result.ok) throw new Error(result.error)
  for (const [i, target] of result.images.entries()) await upload(target, entries[i]![1])
  return result.images.map(({ key, path }) => ({ key, path }))
}

beforeEach(() => {
  globals.__blogFixtureStore = undefined
  globals.__blogFixtureMedia = undefined
  vi.mocked(requireAdmin).mockResolvedValue({ sub: 'admin', email: 'admin@example.test' })
  vi.mocked(forgetExternalEntries).mockClear()
})

describe('copying a YouTube item’s images', () => {
  it('approves a Short with its avatar and frame, named by the server, on its trail', async () => {
    const reported = await copied(SHORT, [media('frame'), FRAME], [media('avatar'), AVATAR])
    expect(reported.map((c) => c.path)).toEqual([
      '/media/trail/youtube/2026/shortRemote-frame-rs-720x1280.webp',
      '/media/trail/youtube/avatars/fixturechannelavatar00-128x128.webp',
    ])
    expect(await recordCopiesAction(SHORT, reported, {})).toEqual({
      ok: true,
      approved: true,
      recorded: 2,
    })
    const entry = publicEntry(item(SHORT), 'tr')
    expect(entry?.source === 'youtube' && entry.payload).toMatchObject({
      frame: { src: reported[0]!.path, width: 720, height: 1280 },
      channel: { avatar: reported[1]!.path },
    })
    expect(forgetExternalEntries).toHaveBeenCalledWith(['tr'])
  })

  it('takes the middle of a thumbnail for a Short YouTube has no frame for, in 9:16', async () => {
    const [frame] = await copied(SHORT, [media('frame'), { width: 405, height: 720 }])
    expect(frame!.path).toBe('/media/trail/youtube/2026/shortRemote-frame-rs-405x720.webp')
    for (const size of [THUMB, { width: 720, height: 720 }]) {
      expect(
        await presignCopiesAction(SHORT, [{ key: media('frame').key, ...size }])
      ).toMatchObject({
        ok: false,
      })
    }
  })

  it('uploads the channel’s avatar once: another item records the file that is there', async () => {
    const [avatar] = await copied(SHORT, [media('avatar'), AVATAR])
    await recordCopiesAction(SHORT, [avatar!], null)
    const other = 'youtube:videoRemote'
    const result = await presignCopiesAction(other, [
      { key: media('avatar', other).key, ...AVATAR },
    ])
    expect(result).toEqual({
      ok: true,
      images: [{ key: avatar!.key, path: avatar!.path, present: true }],
    })
  })

  it('trusts nothing the browser says about a copy', async () => {
    const [frame, avatar] = await copied(SHORT, [media('frame'), FRAME], [media('avatar'), AVATAR])
    const lies = [
      // Another video's picture, another role's path, another size, somewhere else.
      [{ key: 'videoRemote/thumbnail', path: frame!.path }],
      [{ key: media('frame').key, path: avatar!.path }],
      [{ key: media('frame').key, path: frame!.path.replace('720x1280', '405x720') }],
      [{ key: media('frame').key, path: frame!.path.replace('shortRemote', 'videoRemote') }],
      [{ key: media('frame').key, path: '/media/2026/x-rs-720x1280.webp' }],
      [{ key: 'avatar/fixturechannelavatar00/../x', path: avatar!.path }],
    ]
    for (const copies of lies) {
      const result = await recordCopiesAction(SHORT, copies, {})
      expect(result.ok, JSON.stringify(copies)).toBe(false)
      expect(item(SHORT).status).toBe('PENDING')
      expect(item(SHORT).copies).toBeUndefined()
    }
    for (const id of ['youtube:nothing00000', 'bluesky:3m7eremoteim2']) {
      expect(
        await presignCopiesAction(id, [{ key: media('frame').key, ...FRAME }]),
        id
      ).toMatchObject({ ok: false })
    }
  })

  it('makes an approved Short a video in one update, with the thumbnail its card now needs', async () => {
    expect(publicEntry(item(APPROVED), 'en')).not.toBeNull()
    // Without the thumbnail the change is refused, and nothing changes.
    expect(await recordCopiesAction(APPROVED, [], { kind: 'video' }, 'save')).toMatchObject({
      ok: false,
    })
    const reported = await copied(APPROVED, [media('thumbnail', APPROVED), THUMB])
    expect(await recordCopiesAction(APPROVED, reported, { kind: 'video' }, 'save')).toEqual({
      ok: true,
      approved: false,
      recorded: 1,
    })
    const after = item(APPROVED)
    expect(after.status).toBe('APPROVED')
    expect(after.entry).toMatchObject({
      href: 'https://www.youtube.com/watch?v=shortCopied',
      payload: { kind: 'video', frame: null },
    })
    const entry = publicEntry(after, 'en')
    expect(entry?.source === 'youtube' && entry.payload.thumbnail).toMatchObject({
      src: reported[0]!.path,
    })
    expect(forgetExternalEntries).toHaveBeenCalledWith(['en'])
    // Anything but approving or saving is refused.
    expect(await recordCopiesAction(APPROVED, reported, {}, 'publish' as never)).toMatchObject({
      ok: false,
      recorded: 0,
    })
  })

  it('saves a pending item’s change with its copies, and leaves it pending', async () => {
    const reported = await copied(SHORT, [media('thumbnail'), THUMB])
    expect(await recordCopiesAction(SHORT, reported, { kind: 'video' }, 'save')).toEqual({
      ok: true,
      approved: false,
      recorded: 1,
    })
    expect(item(SHORT)).toMatchObject({
      status: 'PENDING',
      approvedAt: null,
      entry: { payload: { kind: 'video' } },
    })
    expect(forgetExternalEntries).not.toHaveBeenCalled()
  })

  it('deletes an item’s own copies with it, never the channel’s avatar', async () => {
    const reported = await copied(SHORT, [media('frame'), FRAME], [media('avatar'), AVATAR])
    await recordCopiesAction(SHORT, reported, {})
    const frame = reported[0]!.path
    const files = [frame, frame.replace('.webp', '.w640.webp'), reported[1]!.path]
    for (const file of files) expect(await fixtureMediaBucket.peek(file, 4)).not.toBeNull()
    expect(await deleteTrailItemAction(SHORT)).toEqual({ ok: true })
    expect(item(SHORT)).toBeUndefined()
    expect(await fixtureMediaBucket.peek(files[0]!, 4)).toBeNull()
    expect(await fixtureMediaBucket.peek(files[1]!, 4)).toBeNull()
    expect(await fixtureMediaBucket.peek(files[2]!, 4)).not.toBeNull()
  })
})
