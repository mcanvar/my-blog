import { describe, expect, it } from 'vitest'
import { JPEG, PNG, webpHeader } from '@/test/webp'
import { MEDIA_CACHE_CONTROL } from '../content/media'
import { buildFixtureTrail } from '../data/fixtures/trail'
import type { MediaBucket, StoredObject } from '../media/bucket'
import { defaultSettings } from '../site'
import { remoteMedia } from './copies'
import { checkCopy } from './copy-check'
import { copyPlan } from './copy-files'

/*
 * The server records a copy only after looking at it in the bucket. Each test is a lie the browser
 * could tell about a copy, or an upload that went wrong.
 */

const items = buildFixtureTrail(defaultSettings)
const item = items.find((i) => i.id === 'bluesky:3m7eremoteim2')!
const other = items.find((i) => i.id === 'bluesky:3m7tvideotxt2')!
const [avatar, image] = remoteMedia(item.entry).media as [
  ReturnType<typeof remoteMedia>['media'][number],
  ReturnType<typeof remoteMedia>['media'][number],
]
const size = { width: 2000, height: 1500 }
const plan = copyPlan(item, image, size)!

type Store = Map<string, StoredObject>

const stored = (head: Uint8Array, change: Partial<StoredObject> = {}): StoredObject => ({
  contentType: 'image/webp',
  cacheControl: MEDIA_CACHE_CONTROL,
  size: 50_000,
  head,
  ...change,
})

/** The bucket after an honest upload of `plan`'s files. */
function uploaded(files = plan.files, height = size.height, width = size.width): Store {
  return new Map(
    files.map((file) => [
      file.path,
      stored(webpHeader.lossy(file.width, Math.round((height * file.width) / width))),
    ])
  )
}

const bucket = (store: Store): Pick<MediaBucket, 'peek'> => ({
  async peek(path, bytes) {
    const object = store.get(path)
    return object ? { ...object, head: object.head.slice(0, bytes) } : null
  },
})

describe('checking a copy the browser reports', () => {
  it('records an honest copy at the size its name says', async () => {
    expect(await checkCopy(bucket(uploaded()), item, image, plan.path)).toEqual({
      ok: true,
      copy: { src: plan.path, width: 2000, height: 1500 },
    })
    const square = copyPlan(item, avatar, { width: 128, height: 128 })!
    const store = new Map([[square.path, stored(webpHeader.extended(128, 128))]])
    expect(await checkCopy(bucket(store), item, avatar, square.path)).toMatchObject({ ok: true })
  })

  it('takes smaller copies one pixel off in height, as resizing rounds', async () => {
    const store = uploaded()
    store.set(plan.files[1]!.path, stored(webpHeader.lossy(640, 481)))
    expect(await checkCopy(bucket(store), item, image, plan.path)).toMatchObject({ ok: true })
  })

  it('refuses a path the site did not name for that key', async () => {
    const elsewhere = [
      copyPlan(other, remoteMedia(other.entry).media[1]!, { width: 1080, height: 1920 })!.path,
      copyPlan(item, avatar, { width: 128, height: 128 })!.path,
      plan.path.replace('/2026/', '/2025/'),
      plan.path.replace('-rs-2000x1500', '-rs-02000x1500'),
      plan.path.replace('-rs-', '-'),
      plan.path.replace('.webp', '.png'),
      `${plan.path}?x=1`,
      '/media/2026/cover-a1b2c3-rs-2000x1500.webp',
      '/media/trail/bluesky/2026/../../2026/cover-rs-2000x1500.webp',
      'https://evil.example/x-rs-2000x1500.webp',
      // A size the site does not copy an image at, even if the files were there.
      plan.path.replace('2000x1500', '2400x1800'),
    ]
    for (const path of elsewhere) {
      const store = new Map([[path, stored(webpHeader.lossy(2000, 1500))]])
      expect(await checkCopy(bucket(store), item, image, path), path).toEqual({
        ok: false,
        reason: 'the copy is not where the site keeps it',
      })
    }
    // An avatar is only ever its fixed square.
    const big = copyPlan(item, avatar, { width: 128, height: 128 })!.path.replace(
      '128x128',
      '256x256'
    )
    const store = new Map([[big, stored(webpHeader.lossy(256, 256))]])
    expect(await checkCopy(bucket(store), item, avatar, big)).toMatchObject({ ok: false })
  })

  it('refuses a copy whose files are missing', async () => {
    for (const missing of plan.files) {
      const store = uploaded()
      store.delete(missing.path)
      expect(await checkCopy(bucket(store), item, image, plan.path)).toEqual({
        ok: false,
        reason: `${missing.width === 2000 ? 'the copy' : `its ${missing.width}-pixel copy`} is not on the site`,
      })
    }
  })

  it('refuses files stored otherwise than the uploads store them', async () => {
    for (const change of [
      { contentType: 'image/png' },
      { contentType: 'image/svg+xml' },
      { contentType: null },
      { cacheControl: 'no-cache' },
      { size: 0 },
      { size: 10 * 1024 * 1024 + 1 },
    ]) {
      const store = uploaded()
      store.set(plan.path, { ...store.get(plan.path)!, ...change })
      expect(
        await checkCopy(bucket(store), item, image, plan.path),
        JSON.stringify(change)
      ).toEqual({ ok: false, reason: 'the copy is not stored the way the site stores images' })
    }
  })

  it('refuses files that are not WebP, whatever they are labelled', async () => {
    for (const head of [JPEG, PNG, new TextEncoder().encode('<svg/>'.padEnd(40))]) {
      const store = uploaded()
      store.set(plan.path, stored(head))
      expect(await checkCopy(bucket(store), item, image, plan.path)).toEqual({
        ok: false,
        reason: 'the copy is not a WebP image',
      })
    }
  })

  it('refuses a copy of another size than the browser reported', async () => {
    for (const [width, height] of [
      [2000, 1501],
      [1999, 1500],
      [4000, 3000],
      [128, 128],
    ]) {
      const store = uploaded()
      store.set(plan.path, stored(webpHeader.lossy(width!, height!)))
      expect(await checkCopy(bucket(store), item, image, plan.path)).toEqual({
        ok: false,
        reason: `the copy is ${width}×${height} pixels, not the size it was made for`,
      })
    }
    const store = uploaded()
    store.set(plan.files[2]!.path, stored(webpHeader.lossy(1100, 825)))
    expect(await checkCopy(bucket(store), item, image, plan.path)).toEqual({
      ok: false,
      reason: 'its 1200-pixel copy is 1100×825 pixels, not the size it was made for',
    })
  })
})
