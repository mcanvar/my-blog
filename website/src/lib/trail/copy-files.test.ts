import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import { remoteMedia, type RemoteMedia } from './copies'
import {
  AVATAR_COPY_SIZE,
  copyPathSize,
  copyPlan,
  copySize,
  isTrailMediaPath,
  ownCopies,
  ownCopyFiles,
} from './copy-files'
import type { TrailItem } from './item'

const items = buildFixtureTrail(defaultSettings)
const item = (id: string) => structuredClone(items.find((i) => i.id === id)!)
const imagePost = item('bluesky:3m7eremoteim2')
const videoPost = item('bluesky:3m7tvideotxt2')
const linkPost = item('bluesky:3m7tquotelnk2')
const media = (of: TrailItem, role: RemoteMedia['role']) =>
  remoteMedia(of.entry).media.find((m) => m.role === role)!
const blob = (m: RemoteMedia) => m.key.split('/')[1]!

describe('copy sizes', () => {
  it('makes avatars a fixed square, whatever their size', () => {
    for (const source of [
      { width: 1000, height: 1000 },
      { width: 40, height: 60 },
    ]) {
      expect(copySize('avatar', source)).toEqual({ width: 128, height: 128 })
      expect(copySize('quote-avatar', source)).toEqual({ width: 128, height: 128 })
    }
  })

  it('gives post images and video stills the post images’ rules: 2000 wide at most', () => {
    expect(copySize('image', { width: 4000, height: 3000 })).toEqual({ width: 2000, height: 1500 })
    expect(copySize('video-still', { width: 1080, height: 1920 })).toEqual({
      width: 1080,
      height: 1920,
    })
    expect(copySize('image', { width: 652, height: 4000 })).toEqual({ width: 652, height: 4000 })
  })

  it('draws link-card images no wider than the card needs', () => {
    expect(copySize('link-thumb', { width: 1000, height: 525 })).toEqual({
      width: 960,
      height: 504,
    })
    expect(copySize('link-thumb', { width: 600, height: 315 })).toEqual({ width: 600, height: 315 })
  })

  it('copies nothing too small to name or too tall to store', () => {
    expect(copySize('image', { width: 1, height: 1 })).toBeNull()
    expect(copySize('link-thumb', { width: 1000, height: 5 })).toBeNull()
    expect(copySize('image', { width: 100, height: 30_000 })).toBeNull()
    expect(copySize('image', { width: 0, height: 0 })).toBeNull()
  })
})

describe('copy names', () => {
  it('puts an item’s own images under its year, named by record key and blob, with smaller copies', () => {
    const image = media(imagePost, 'image')
    const plan = copyPlan(imagePost, image, { width: 2000, height: 1500 })!
    const path = `/media/trail/bluesky/2026/3m7eremoteim2-${blob(image)}-rs-2000x1500.webp`
    expect(plan).toEqual({
      path,
      files: [
        { path, width: 2000 },
        { path: path.replace('.webp', '.w640.webp'), width: 640 },
        { path: path.replace('.webp', '.w1200.webp'), width: 1200 },
      ],
    })
    const still = media(videoPost, 'video-still')
    expect(
      copyPlan(videoPost, still, { width: 1080, height: 1920 })?.files.map((f) => f.width)
    ).toEqual([1080, 640])
    const small = copyPlan(imagePost, image, { width: 600, height: 400 })!
    expect(small.files).toEqual([{ path: small.path, width: 600 }])
  })

  it('stores a link-card image as one file', () => {
    const thumb = media(linkPost, 'link-thumb')
    expect(copyPlan(linkPost, thumb, { width: 960, height: 504 })).toEqual({
      path: `/media/trail/bluesky/2026/3m7tquotelnk2-${blob(thumb)}-960x504.webp`,
      files: [
        { path: `/media/trail/bluesky/2026/3m7tquotelnk2-${blob(thumb)}-960x504.webp`, width: 960 },
      ],
    })
  })

  it('stores an avatar once, whichever item copies it', () => {
    const avatar = media(imagePost, 'avatar')
    const size = { width: AVATAR_COPY_SIZE, height: AVATAR_COPY_SIZE }
    const plan = copyPlan(imagePost, avatar, size)!
    expect(plan.path).toBe(`/media/trail/bluesky/avatars/${blob(avatar)}-128x128.webp`)
    expect(copyPlan(videoPost, media(videoPost, 'avatar'), size)).toEqual(plan)
    expect(copyPlan(linkPost, { ...avatar, role: 'quote-avatar' }, size)).toEqual(plan)
  })

  it('gives the same names every time', () => {
    const image = media(imagePost, 'image')
    const size = { width: 2000, height: 1500 }
    expect(copyPlan(item(imagePost.id), image, size)).toEqual(copyPlan(imagePost, image, size))
    expect(isTrailMediaPath(copyPlan(imagePost, image, size)!.path)).toBe(true)
  })

  it('names nothing for a key, size, item or source it cannot trust', () => {
    const image = media(imagePost, 'image')
    const size = { width: 2000, height: 1500 }
    for (const key of ['../../media/2026/post', 'did:plc:x/y', `${image.key}/..`, ''])
      expect(copyPlan(imagePost, { ...image, key }, size), key).toBeNull()
    expect(copyPlan(imagePost, image, { width: 2001, height: 1500 })).toBeNull()
    expect(copyPlan(imagePost, image, { width: 2000.5, height: 1500 })).toBeNull()
    expect(copyPlan(imagePost, media(imagePost, 'avatar'), size)).toBeNull()
    expect(
      copyPlan(linkPost, media(linkPost, 'link-thumb'), { width: 1000, height: 525 })
    ).toBeNull()
    for (const id of ['bluesky:../x', 'bluesky:', 'youtube:abc', 'bluesky:a/b'])
      expect(copyPlan({ ...imagePost, id }, image, size), id).toBeNull()
    const undated = { ...imagePost, entry: { ...imagePost.entry, occurredAt: 'soon' } }
    expect(copyPlan(undated, image, size)).toBeNull()
    const photo = items.find((i) => i.entry.source === 'google-photos')!
    expect(copyPlan(photo, image, size)).toBeNull()
  })

  it('reads the size a name gives, in its one spelling', () => {
    expect(copyPathSize('/media/trail/bluesky/2026/a-b-rs-2000x1500.webp')).toEqual({
      width: 2000,
      height: 1500,
    })
    expect(copyPathSize('/media/trail/bluesky/2026/a-b-rs-02000x1500.webp')).toBeNull()
    expect(copyPathSize('/media/trail/bluesky/2026/a-b-rs-2000x1500.w640.webp')).toBeNull()
    expect(copyPathSize('/media/trail/bluesky/2026/a-b.webp')).toBeNull()
  })
})

describe('an item’s own copies', () => {
  const image = media(imagePost, 'image')
  const avatar = media(imagePost, 'avatar')
  const own = copyPlan(imagePost, image, { width: 2000, height: 1500 })!
  const shared = copyPlan(imagePost, avatar, { width: 128, height: 128 })!
  const copied: TrailItem = {
    ...imagePost,
    copies: {
      [image.key]: { src: own.path, width: 2000, height: 1500 },
      [avatar.key]: { src: shared.path, width: 128, height: 128 },
    },
  }

  it('are its images with their smaller copies, never the avatar', () => {
    expect(ownCopies(copied)).toEqual([own.path])
    expect(ownCopyFiles(copied)).toEqual(own.files.map((file) => file.path))
  })

  it('never include a file named for another item, or a path the site would not name', () => {
    const elsewhere = copyPlan(videoPost, media(videoPost, 'video-still'), {
      width: 1080,
      height: 1920,
    })!
    for (const src of [
      elsewhere.path,
      '/media/2026/cover-a1b2c3-rs-1600x900.webp',
      own.path.replace('/2026/', '/2025/'),
      own.path.replace('3m7eremoteim2', '3m7eremoteim3'),
      `/media/trail/bluesky/2026/3m7eremoteim2-${blob(avatar)}-rs-2000x1500.webp`,
    ]) {
      const other = { ...imagePost, copies: { [image.key]: { src, width: 2000, height: 1500 } } }
      expect(ownCopyFiles(other), src).toEqual([])
    }
    expect(ownCopyFiles(imagePost)).toEqual([])
  })
})
