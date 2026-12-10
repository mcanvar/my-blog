import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  presignCopiesAction,
  recordCopiesAction,
  type CopyTarget,
} from '@/app/admin/actions/copies'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { encodeWebp, postToS3 } from '../media/upload'
import { defaultSettings } from '../site'
import { remoteMedia } from './copies'
import { copyItemImages, copyLock, type CopyStep } from './copy-client'
import { copyPlan } from './copy-files'

/* The browser's side of a copy, with the server's actions, the route and the canvas stood in. */

vi.mock('@/app/admin/actions/copies', () => ({
  presignCopiesAction: vi.fn(),
  recordCopiesAction: vi.fn(),
}))
vi.mock('../media/upload', () => ({
  encodeWebp: vi.fn(async () => new Blob(['webp'], { type: 'image/webp' })),
  postToS3: vi.fn(async () => {}),
}))

const items = buildFixtureTrail(defaultSettings)
const item = items.find((i) => i.id === 'bluesky:3m7egoneimg02')!
const [avatar, first, second] = remoteMedia(item.entry).media

let inFlight = 0
let most = 0
const fetched: string[] = []
const failing = new Set<string>()

beforeEach(() => {
  inFlight = most = 0
  fetched.length = 0
  failing.clear()
  vi.mocked(postToS3).mockClear()
  vi.mocked(encodeWebp).mockClear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      inFlight++
      most = Math.max(most, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight--
      const key = new URL(url, 'https://site.test').searchParams.get('key')!
      fetched.push(key)
      return failing.has(key)
        ? new Response('Bluesky no longer has this image; it may have been deleted there.', {
            status: 502,
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          })
        : new Response(new Blob(['jpeg'], { type: 'image/jpeg' }))
    })
  )
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 4000, height: 3000, close: () => {} }))
  )
  vi.mocked(presignCopiesAction).mockImplementation(async (_id, images) => ({
    ok: true,
    images: images.map(({ key, width, height }): CopyTarget => {
      const media = remoteMedia(item.entry).media.find((m) => m.key === key)!
      const plan = copyPlan(item, media, { width, height })!
      return {
        key,
        path: plan.path,
        present: false,
        uploads: plan.files.map((file) => ({ ...file, url: '/upload', fields: {} })),
      }
    }),
  }))
  vi.mocked(recordCopiesAction).mockImplementation(async (_id, copies, approve) => ({
    ok: true,
    approved: approve !== null,
    recorded: copies.length,
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('copying an item’s images in the browser', () => {
  it('fetches one image at a time, then records them all and approves in one call', async () => {
    const steps: CopyStep[] = []
    const outcome = await copyItemImages(item, { size: '2x1' }, (step) => steps.push(step))
    expect(outcome).toEqual({ ok: true, approved: true, recorded: 3, problems: [] })
    expect(most).toBe(1)
    // The images first, the avatar once the server says it is not on the site yet.
    expect(fetched).toEqual([first!.key, second!.key, avatar!.key])
    expect(steps.filter((s) => s.phase === 'copying')).toEqual([
      { phase: 'copying', done: 1, total: 3 },
      { phase: 'copying', done: 2, total: 3 },
      { phase: 'copying', done: 3, total: 3 },
    ])
    expect(steps.at(-1)).toEqual({ phase: 'saving' })
    // Each image at the site's sizes: 2000, 640, 1200 for a post image; 128 for the avatar.
    expect(vi.mocked(encodeWebp).mock.calls.map((call) => call[1])).toEqual([
      2000, 640, 1200, 2000, 640, 1200, 128,
    ])
    expect(postToS3).toHaveBeenCalledTimes(7)
    expect(recordCopiesAction).toHaveBeenCalledTimes(1)
    expect(vi.mocked(recordCopiesAction).mock.calls[0]![2]).toEqual({ size: '2x1' })
  })

  it('uploads nothing for an avatar already on the site, and does not fetch it', async () => {
    vi.mocked(presignCopiesAction).mockImplementationOnce(async (_id, images) => ({
      ok: true,
      images: images.map(({ key, width, height }) => {
        const media = remoteMedia(item.entry).media.find((m) => m.key === key)!
        const plan = copyPlan(item, media, { width, height })!
        return key === avatar!.key
          ? { key, path: plan.path, present: true as const }
          : { key, path: plan.path, present: false as const, uploads: [] }
      }),
    }))
    await copyItemImages(item, null, () => {})
    expect(fetched).not.toContain(avatar!.key)
    const [, reported] = vi.mocked(recordCopiesAction).mock.calls[0]!
    expect(reported.map((c) => c.key)).toContain(avatar!.key)
  })

  it('does not approve when an image cannot be copied, records the rest, and says which and why', async () => {
    failing.add(second!.key)
    const outcome = await copyItemImages(item, {}, () => {})
    expect(outcome).toEqual({
      ok: false,
      approved: false,
      recorded: 2,
      problems: ['Image 2: Bluesky no longer has this image; it may have been deleted there.'],
    })
    const [, reported, approve] = vi.mocked(recordCopiesAction).mock.calls[0]!
    expect(reported.map((c) => c.key)).toEqual([first!.key, avatar!.key])
    expect(approve).toBeNull()
  })

  it('lets one item copy at a time', () => {
    expect(copyLock.take('a')).toBe(true)
    expect(copyLock.take('b')).toBe(false)
    copyLock.release('b')
    expect(copyLock.current()).toBe('a')
    copyLock.release('a')
    expect(copyLock.take('b')).toBe(true)
    copyLock.release('b')
  })
})
