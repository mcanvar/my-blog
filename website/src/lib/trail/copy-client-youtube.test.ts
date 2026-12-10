import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  presignCopiesAction,
  recordCopiesAction,
  type CopyTarget,
} from '@/app/admin/actions/copies'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { encodeWebp } from '../media/upload'
import { defaultSettings } from '../site'
import { copyableMedia } from './copies'
import { copyItemImages } from './copy-client'
import { copyPlan } from './copy-files'

/* The browser's side of copying a YouTube item's images, with the server and the canvas stood in. */

vi.mock('@/app/admin/actions/copies', () => ({
  presignCopiesAction: vi.fn(),
  recordCopiesAction: vi.fn(),
}))
vi.mock('../media/upload', () => ({
  encodeWebp: vi.fn(async () => new Blob(['webp'], { type: 'image/webp' })),
  postToS3: vi.fn(async () => {}),
}))

const items = buildFixtureTrail(defaultSettings)
const short = items.find((i) => i.id === 'youtube:shortRemote')!
const approved = items.find((i) => i.id === 'youtube:shortCopied')!
let bitmap = { width: 1280, height: 720 }
const fetched: string[] = []

beforeEach(() => {
  fetched.length = 0
  vi.mocked(encodeWebp).mockClear()
  vi.mocked(recordCopiesAction).mockClear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetched.push(new URL(url, 'https://site.test').searchParams.get('key')!)
      return new Response(new Blob(['jpeg'], { type: 'image/jpeg' }))
    })
  )
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ ...bitmap, close: () => {} }))
  )
  vi.mocked(presignCopiesAction).mockImplementation(async (id, images) => {
    const item = items.find((i) => i.id === id)!
    return {
      ok: true,
      images: images.map(({ key, width, height }): CopyTarget => {
        const media = copyableMedia(item.entry)!.find((m) => m.key === key)!
        const plan = copyPlan(item, media, { width, height })!
        return {
          key,
          path: plan.path,
          present: false,
          uploads: plan.files.map((file) => ({ ...file, url: '/upload', fields: {} })),
        }
      }),
    }
  })
  vi.mocked(recordCopiesAction).mockImplementation(async (_id, copies, approve, then) => ({
    ok: true,
    approved: approve !== null && then !== 'save',
    recorded: copies.length,
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('copying a YouTube item’s images in the browser', () => {
  it('draws a Short’s frame from the middle of what it gets, in 9:16, and the avatar square', async () => {
    // YouTube had no frame: the route answered with the 16:9 thumbnail.
    bitmap = { width: 1280, height: 720 }
    const outcome = await copyItemImages(short, {}, () => {})
    expect(outcome).toEqual({ ok: true, approved: true, recorded: 2, problems: [] })
    expect(fetched).toEqual(['shortRemote/frame', 'avatar/fixturechannelavatar00'])
    const calls = vi.mocked(encodeWebp).mock.calls.map(([, width, area]) => ({ width, area }))
    expect(calls).toEqual([
      { width: 405, area: { x: 437.5, y: 0, width: 405, height: 720 } },
      { width: 128, area: { x: 280, y: 0, width: 720, height: 720 } },
    ])
  })

  it('copies the picture of the card the change makes, then saves the change with it', async () => {
    bitmap = { width: 1280, height: 720 }
    const outcome = await copyItemImages(approved, { kind: 'video' }, () => {}, 'save')
    expect(outcome).toEqual({ ok: true, approved: false, recorded: 1, problems: [] })
    expect(fetched).toEqual(['shortCopied/thumbnail'])
    expect(vi.mocked(encodeWebp).mock.calls.map(([, width]) => width)).toEqual([1280, 640, 1200])
    const [id, copies, change, then] = vi.mocked(recordCopiesAction).mock.calls[0]!
    expect([id, copies.map((c) => c.key), change, then]).toEqual([
      'youtube:shortCopied',
      ['shortCopied/thumbnail'],
      { kind: 'video' },
      'save',
    ])
  })
})
