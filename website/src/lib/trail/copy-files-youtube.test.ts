import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import { copyableMedia, remoteMedia, type RemoteMedia } from './copies'
import {
  copyArea,
  copyPlan,
  copySize,
  isCopySize,
  ownCopies,
  ownCopyFiles,
  TRAIL_MEDIA_PREFIX,
} from './copy-files'
import type { TrailItem } from './item'
import { withKind } from './sources/youtube/kind'
import { frameUrl, thumbnailUrl } from './sources/youtube/urls'

/* Where a YouTube item's images go on the site, at what size, and which of them are its own. */

const items = buildFixtureTrail(defaultSettings)
const item = (id: string) => structuredClone(items.find((i) => i.id === id)!)
const shortItem = item('youtube:shortRemote') // 2026
const videoItem = item('youtube:videoRemote') // 2026
const media = (of: TrailItem, role: RemoteMedia['role']) =>
  copyableMedia(of.entry)!.find((m) => m.role === role)!

describe('YouTube copy sizes', () => {
  it('copies a thumbnail in the 16:9 of the card’s box, from its middle, 1280 wide at most', () => {
    expect(copySize('thumbnail', { width: 1280, height: 720 })).toEqual({
      width: 1280,
      height: 720,
    })
    // YouTube's 4:3 thumbnails have bars above and below the picture: they are left out.
    expect(copySize('thumbnail', { width: 480, height: 360 })).toEqual({ width: 480, height: 270 })
    expect(copySize('thumbnail', { width: 640, height: 480 })).toEqual({ width: 640, height: 360 })
    expect(copySize('thumbnail', { width: 120, height: 90 })).toEqual({ width: 120, height: 68 })
    expect(copySize('thumbnail', { width: 2560, height: 1440 })).toEqual({
      width: 1280,
      height: 720,
    })
  })

  it('copies a Short’s frame in 9:16, 720 wide at most, or the middle of a thumbnail for one', () => {
    expect(copySize('frame', { width: 720, height: 1280 })).toEqual({ width: 720, height: 1280 })
    // A Short YouTube has no frame for: the middle of its 16:9 or 4:3 thumbnail.
    expect(copySize('frame', { width: 1280, height: 720 })).toEqual({ width: 405, height: 720 })
    expect(copySize('frame', { width: 480, height: 360 })).toEqual({ width: 202, height: 359 })
    expect(copySize('frame', { width: 1080, height: 1920 })).toEqual({ width: 720, height: 1280 })
  })

  it('takes copies of exactly that shape and nothing outside the limits', () => {
    expect(isCopySize('thumbnail', { width: 1280, height: 720 })).toBe(true)
    expect(isCopySize('thumbnail', { width: 1280, height: 721 })).toBe(false)
    expect(isCopySize('thumbnail', { width: 1281, height: 721 })).toBe(false)
    expect(isCopySize('thumbnail', { width: 16, height: 9 })).toBe(false)
    expect(isCopySize('frame', { width: 405, height: 720 })).toBe(true)
    expect(isCopySize('frame', { width: 720, height: 720 })).toBe(false)
    expect(isCopySize('frame', { width: 721, height: 1282 })).toBe(false)
    expect(isCopySize('avatar', { width: 128, height: 128 })).toBe(true)
    expect(isCopySize('avatar', { width: 240, height: 240 })).toBe(false)
  })

  it('draws each copy from the middle of the picture, in the copy’s own shape', () => {
    expect(copyArea('thumbnail', { width: 480, height: 360 }, { width: 480, height: 270 })).toEqual(
      {
        x: 0,
        y: 45,
        width: 480,
        height: 270,
      }
    )
    expect(copyArea('frame', { width: 1280, height: 720 }, { width: 405, height: 720 })).toEqual({
      x: 437.5,
      y: 0,
      width: 405,
      height: 720,
    })
    const area = copyArea('frame', { width: 480, height: 360 }, { width: 202, height: 359 })!
    expect(area.height).toBe(360)
    expect(area.width / area.height).toBeCloseTo(202 / 359, 10)
    expect(copyArea('avatar', { width: 800, height: 600 }, { width: 128, height: 128 })).toEqual({
      x: 100,
      y: 0,
      width: 600,
      height: 600,
    })
    expect(
      copyArea('image', { width: 800, height: 600 }, { width: 800, height: 600 })
    ).toBeUndefined()
  })
})

describe('YouTube copy names', () => {
  it('names a picture by the video and its role, under the year it was published', () => {
    const frame = copyPlan(shortItem, media(shortItem, 'frame'), { width: 720, height: 1280 })
    expect(frame).toEqual({
      path: '/media/trail/youtube/2026/shortRemote-frame-rs-720x1280.webp',
      files: [
        { path: '/media/trail/youtube/2026/shortRemote-frame-rs-720x1280.webp', width: 720 },
        { path: '/media/trail/youtube/2026/shortRemote-frame-rs-720x1280.w640.webp', width: 640 },
      ],
    })
    const thumbnail = copyPlan(videoItem, media(videoItem, 'thumbnail'), {
      width: 1280,
      height: 720,
    })
    expect(thumbnail?.files.map((f) => f.path)).toEqual([
      '/media/trail/youtube/2026/videoRemote-thumbnail-rs-1280x720.webp',
      '/media/trail/youtube/2026/videoRemote-thumbnail-rs-1280x720.w640.webp',
      '/media/trail/youtube/2026/videoRemote-thumbnail-rs-1280x720.w1200.webp',
    ])
  })

  it('names the channel’s avatar once for every item, by its own path', () => {
    const a = copyPlan(shortItem, media(shortItem, 'avatar'), { width: 128, height: 128 })
    const b = copyPlan(videoItem, media(videoItem, 'avatar'), { width: 128, height: 128 })
    expect(a).toEqual({
      path: '/media/trail/youtube/avatars/fixturechannelavatar00-128x128.webp',
      files: [
        { path: '/media/trail/youtube/avatars/fixturechannelavatar00-128x128.webp', width: 128 },
      ],
    })
    expect(b).toEqual(a)
  })

  it('names nothing for another video’s key, a key of another role, or a size it does not copy', () => {
    const frame = media(shortItem, 'frame')
    for (const [m, size] of [
      [
        { ...frame, key: 'videoRemote/frame' },
        { width: 720, height: 1280 },
      ],
      [
        { ...frame, role: 'thumbnail' as const },
        { width: 1280, height: 720 },
      ],
      [
        { ...frame, key: 'shortRemote/frame/../x' },
        { width: 720, height: 1280 },
      ],
      [frame, { width: 1280, height: 720 }],
      [
        { ...media(shortItem, 'avatar'), role: 'frame' as const },
        { width: 720, height: 1280 },
      ],
      [
        { ...frame, role: 'avatar' as const },
        { width: 128, height: 128 },
      ],
    ] as const) {
      expect(copyPlan(shortItem, m, size), JSON.stringify(m)).toBeNull()
    }
  })

  it('finds both pictures of an item copyable, for a correction of Short or video', () => {
    expect(remoteMedia(videoItem.entry).media.map((m) => m.key)).toEqual([
      'avatar/fixturechannelavatar00',
      'videoRemote/thumbnail',
    ])
    expect(copyableMedia(videoItem.entry)).toEqual([
      ...remoteMedia(videoItem.entry).media.slice(0, 1),
      {
        key: 'videoRemote/frame',
        url: frameUrl('videoRemote'),
        role: 'frame',
        fallback: thumbnailUrl('videoRemote', 'maxresdefault'),
      },
      remoteMedia(videoItem.entry).media[1],
    ])
    expect(withKind(videoItem.entry.payload, 'video')).toBe(videoItem.entry.payload)
  })
})

describe('an item’s own YouTube copies', () => {
  it('are its pictures, never the avatar other items show, and come with their smaller copies', () => {
    const avatar = {
      src: `${TRAIL_MEDIA_PREFIX}youtube/avatars/fixturechannelavatar00-128x128.webp`,
      width: 128,
      height: 128,
    }
    const frame = {
      src: '/media/trail/youtube/2026/shortRemote-frame-rs-720x1280.webp',
      width: 720,
      height: 1280,
    }
    const thumbnail = {
      src: '/media/trail/youtube/2026/shortRemote-thumbnail-rs-480x270.webp',
      width: 480,
      height: 270,
    }
    const copied: TrailItem = {
      ...shortItem,
      copies: {
        'avatar/fixturechannelavatar00': avatar,
        'shortRemote/frame': frame,
        'shortRemote/thumbnail': thumbnail,
        // Not its own: another video's name, and a file somewhere else.
        'videoRemote/frame': {
          ...frame,
          src: '/media/trail/youtube/2026/videoRemote-frame-rs-720x1280.webp',
        },
        'shortRemote/frame-x': { ...frame },
      },
    }
    copied.copies!['shortRemote/thumbnail'] = thumbnail
    expect(ownCopies(copied).sort()).toEqual([frame.src, thumbnail.src].sort())
    expect(ownCopyFiles(copied).sort()).toEqual(
      [frame.src, frame.src.replace('.webp', '.w640.webp'), thumbnail.src].sort()
    )
    const elsewhere = {
      ...copied,
      copies: { 'shortRemote/frame': { ...frame, src: '/media/2026/x-rs-720x1280.webp' } },
    }
    expect(ownCopies(elsewhere)).toEqual([])
  })
})
