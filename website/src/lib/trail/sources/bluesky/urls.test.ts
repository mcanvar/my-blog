import { describe, expect, it } from 'vitest'
import { at, cid, OTHER, OWNER } from '../../../../test/bluesky'
import {
  blueskyMediaKey,
  blueskyMediaKind,
  blueskyPreviewUrl,
  isBlueskyMedia,
  postUrl,
  profileUrl,
} from './urls'

describe('Bluesky media addresses', () => {
  it('knows each shape the API returns, and only in its own kind', () => {
    const shapes = {
      avatar: at.avatar('a', OTHER),
      image: at.image('b'),
      thumb: at.thumb('c'),
      'video-still': at.still('d'),
    } as const
    for (const [kind, url] of Object.entries(shapes)) {
      expect(blueskyMediaKind(url), url).toBe(kind)
      for (const other of Object.keys(shapes))
        expect(isBlueskyMedia(other as keyof typeof shapes, url)).toBe(other === kind)
    }
  })

  it('refuses every other address, however close', () => {
    const blob = cid('x')
    for (const url of [
      `http://cdn.bsky.app/img/avatar/plain/${OWNER}/${blob}`,
      `https://cdn.bsky.app/img/avatar/plain/${OWNER}/${blob}@jpeg`,
      `https://cdn.bsky.app/img/avatar/plain/${OWNER}/${blob}?x=1`,
      `https://cdn.bsky.app/img/avatar/plain/${OWNER}/${blob}/`,
      `https://cdn.bsky.app/img/banner/plain/${OWNER}/${blob}`,
      `https://cdn.bsky.app/img/avatar_thumbnail/plain/${OWNER}/${blob}`,
      `https://cdn.bsky.app/img/feed_fullsize/plain/did:web:example.com/${blob}`,
      `https://cdn.bsky.app/img/feed_fullsize/plain/${OWNER}/bafyrei${blob.slice(7)}`,
      `https://cdn.bsky.app/img/feed_fullsize/plain/${OWNER}/${blob.slice(0, -1)}`,
      `https://cdn.bsky.app/img/feed_fullsize/plain/${OWNER}/${blob}a`,
      `https://cdn.bsky.app/img/feed_fullsize/plain/${OWNER.toUpperCase()}/${blob}`,
      `https://cdn.bsky.app.evil.example/img/feed_fullsize/plain/${OWNER}/${blob}`,
      `https://evil.example/https://cdn.bsky.app/img/feed_fullsize/plain/${OWNER}/${blob}`,
      `https://user@cdn.bsky.app/img/feed_fullsize/plain/${OWNER}/${blob}`,
      `https://cdn.bsky.app:443/img/feed_fullsize/plain/${OWNER}/${blob}`,
      `https://video.bsky.app/watch/${OWNER}/${blob}/thumbnail.jpg`,
      `https://video.bsky.app/watch/${encodeURIComponent(OWNER)}/${blob}/playlist.m3u8`,
      `https://video.bsky.app/watch/${encodeURIComponent(OWNER)}/${blob}/thumbnail.png`,
      `https://video.cdn.bsky.app/hls/${OWNER}/${blob}/thumbnail.jpg`,
      `/media/trail/a.webp`,
      `data:image/png;base64,AAAA`,
      '',
    ]) {
      expect(blueskyMediaKind(url), url).toBeNull()
      expect(blueskyMediaKey(url), url).toBeNull()
    }
    for (const value of [null, undefined, 42, {}, [at.image('a')]])
      expect(blueskyMediaKind(value)).toBeNull()
  })

  it('keys a copy by the blob, whichever way the address writes the DID', () => {
    expect(blueskyMediaKey(at.image('b'))).toBe(`${OWNER}/${cid('b')}`)
    expect(blueskyMediaKey(at.still('d'))).toBe(`${OWNER}/${cid('d')}`)
    expect(blueskyMediaKey(at.avatar('a', OTHER))).toBe(`${OTHER}/${cid('a')}`)
    // The same blob at another size is the same image.
    expect(blueskyMediaKey(at.imageThumb('b'))).toBe(blueskyMediaKey(at.image('b')))
  })

  it('previews a post image at the feed’s size and leaves the rest alone', () => {
    expect(blueskyPreviewUrl(at.image('b'))).toBe(at.imageThumb('b'))
    for (const url of [at.avatar('a'), at.thumb('c'), at.still('d')])
      expect(blueskyPreviewUrl(url)).toBe(url)
  })

  it('links a post by DID, so the link outlives the handle', () => {
    expect(postUrl(OWNER, '3n3r7fsg2h22m')).toBe(
      `https://bsky.app/profile/${OWNER}/post/3n3r7fsg2h22m`
    )
    expect(profileUrl(OWNER)).toBe(`https://bsky.app/profile/${OWNER}`)
  })
})
