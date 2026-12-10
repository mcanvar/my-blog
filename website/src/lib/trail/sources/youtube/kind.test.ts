import { describe, expect, it } from 'vitest'
import { withKind } from './kind'
import { frameUrl } from './urls'

const video = {
  videoId: 'abcdefghijk',
  kind: 'video',
  title: 'A video',
  thumbnail: { src: 'https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg', alt: '' },
  frame: null,
}

describe('a YouTube payload as the other kind of card', () => {
  it('gives a Short its frame at YouTube’s address, or keeps the one it has', () => {
    expect(withKind(video, 'short')).toEqual({
      ...video,
      kind: 'short',
      frame: { src: frameUrl('abcdefghijk'), alt: '' },
    })
    const copied = {
      src: '/media/trail/youtube/2026/abcdefghijk-frame-rs-720x1280.webp',
      alt: '',
      width: 720,
      height: 1280,
    }
    expect(withKind({ ...video, frame: copied }, 'short')).toMatchObject({
      kind: 'short',
      frame: copied,
    })
  })

  it('gives a video no frame, and leaves a payload of that kind, or unreadable, as it is', () => {
    const short = withKind(video, 'short')
    expect(withKind(short, 'video')).toEqual({ ...video, kind: 'video', frame: null })
    expect(withKind(video, 'video')).toBe(video)
    expect(withKind(null, 'short')).toBeNull()
    expect(withKind({ ...video, videoId: 'x/../y' }, 'short')).toMatchObject({ frame: null })
  })
})
