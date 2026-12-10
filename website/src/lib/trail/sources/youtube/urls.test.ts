import { describe, expect, it } from 'vitest'
import { avatarAt, vid } from '../../../../test/youtube'
import {
  frameUrl,
  isYouTubeMedia,
  thumbnailUrl,
  youtubeMediaKey,
  youtubeMediaKind,
  youtubeMediaVideo,
} from './urls'

const id = vid('urls')

describe('YouTube image addresses', () => {
  it('accepts a thumbnail of each size YouTube names, a Short’s frame and a channel avatar', () => {
    for (const name of ['default', 'mqdefault', 'hqdefault', 'sddefault', 'maxresdefault'] as const)
      expect(youtubeMediaKind(thumbnailUrl(id, name))).toBe('thumbnail')
    expect(youtubeMediaKind(frameUrl(id))).toBe('frame')
    for (const size of [88, 240, 800]) expect(youtubeMediaKind(avatarAt(size))).toBe('avatar')
    expect(
      youtubeMediaKind(
        'https://yt3.ggpht.com/ytc/AIdro_testavatarpath1234=s88-c-k-c0x00ffffff-no-rj'
      )
    ).toBe('avatar')
    expect(
      youtubeMediaKind(
        'https://yt3.googleusercontent.com/testavatarpath1234567=s240-c-k-c0x00ffffff-no-rj'
      )
    ).toBe('avatar')
  })

  it('refuses every other address, however close', () => {
    for (const url of [
      `http://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      `https://i9.ytimg.com/vi/${id}/hqdefault.jpg`,
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg?v=1`,
      `https://i.ytimg.com/vi/${id}/hqdefault_live.jpg`,
      `https://i.ytimg.com/vi_webp/${id}/hqdefault.webp`,
      `https://i.ytimg.com/vi/${id}/hq720.jpg`,
      `https://i.ytimg.com/vi/${id}/oar2.jpg`,
      `https://i.ytimg.com/vi/short/hqdefault.jpg`,
      `https://i.ytimg.com/vi/${id}x/hqdefault.jpg`,
      `https://i.ytimg.com.example.com/vi/${id}/hqdefault.jpg`,
      `https://example.com/https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      'https://yt3.ggpht.com/short=s88-c-k-c0x00ffffff-no-rj',
      'https://yt3.ggpht.com/testavatarpath1234567=s88',
      'https://yt3.ggpht.com/testavatarpath1234567=s88-c-k-c0x00ffffff-no-rj&x=1',
      'https://yt4.ggpht.com/testavatarpath1234567=s88-c-k-c0x00ffffff-no-rj',
      'https://cdn.bsky.app/img/avatar/plain/x/y',
      '/media/trail/a.webp',
      '',
      null,
      42,
    ])
      expect(youtubeMediaKind(url), String(url)).toBeNull()
    expect(isYouTubeMedia('thumbnail', frameUrl(id))).toBe(false)
    expect(isYouTubeMedia('frame', thumbnailUrl(id, 'hqdefault'))).toBe(false)
    expect(isYouTubeMedia('avatar', thumbnailUrl(id, 'hqdefault'))).toBe(false)
  })

  it('keys a copy by the video and the role, so any size of the same thumbnail finds it', () => {
    expect(youtubeMediaKey(thumbnailUrl(id, 'maxresdefault'))).toBe(`${id}/thumbnail`)
    expect(youtubeMediaKey(thumbnailUrl(id, 'sddefault'))).toBe(`${id}/thumbnail`)
    expect(youtubeMediaKey(frameUrl(id))).toBe(`${id}/frame`)
  })

  it('keys an avatar by its path, without its size', () => {
    expect(youtubeMediaKey(avatarAt(88))).toBe(youtubeMediaKey(avatarAt(800)))
    expect(youtubeMediaKey(avatarAt(240))).toBe('avatar/testchannelavatarpath00')
    expect(youtubeMediaKey('https://example.com/a.jpg')).toBeNull()
  })

  it('names the video an image belongs to', () => {
    expect(youtubeMediaVideo(thumbnailUrl(id, 'hqdefault'))).toBe(id)
    expect(youtubeMediaVideo(frameUrl(id))).toBe(id)
    expect(youtubeMediaVideo(avatarAt(88))).toBeNull()
    expect(youtubeMediaVideo('https://example.com/a.jpg')).toBeNull()
  })
})
