import { describe, expect, it, vi } from 'vitest'
import { avatarAt } from '@/test/youtube'
import { JPEG, PNG, webpHeader } from '@/test/webp'
import type { RemoteMedia } from '../../copies'
import { fetchYouTubeImage } from './fetch-image'
import { frameUrl, thumbnailUrl, youtubeMediaKey } from './urls'

/*
 * The server fetches what a YouTube item names, and only that: the exact shapes, the key they are
 * recorded under, no redirect for a video's pictures, and a Short's thumbnail of the same video
 * where YouTube has no frame. The stubbed `fetch` records every request the server would make.
 */

const ID = 'abcdefghijk'
function remote(
  role: RemoteMedia['role'],
  url: string,
  extra: Partial<RemoteMedia> = {}
): RemoteMedia {
  return { role, url, key: youtubeMediaKey(url) ?? 'none/none', ...extra }
}
const thumbnail = remote('thumbnail', thumbnailUrl(ID, 'maxresdefault'))
const frame = remote('frame', frameUrl(ID), { fallback: thumbnailUrl(ID, 'hqdefault') })
const avatar = remote('avatar', avatarAt(240))

type Answer = Response | (() => Response | Promise<Response>)

function upstream(...answers: Answer[]) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(input), init })
    const answer = answers.shift()
    if (!answer) throw new Error(`Unexpected request ${String(input)}`)
    return typeof answer === 'function' ? answer() : answer
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls }
}

const ok = (body: Uint8Array, type: string | null = 'image/jpeg') =>
  new Response(new Uint8Array(body), {
    status: 200,
    headers: type ? { 'content-type': type } : {},
  })
const missing = () =>
  new Response(new Uint8Array(JPEG), { status: 404, headers: { 'content-type': 'image/jpeg' } })
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } })

describe('fetching an image of a YouTube item', () => {
  it('fetches each picture and the avatar at its exact address, once, without credentials', async () => {
    for (const media of [thumbnail, frame, avatar]) {
      const { fetch, calls } = upstream(ok(JPEG))
      expect(await fetchYouTubeImage(media, fetch)).toMatchObject({ ok: true, type: 'image/jpeg' })
      expect(calls.map((c) => c.url)).toEqual([media.url])
      expect(calls[0]!.init).toMatchObject({
        redirect: 'manual',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
    }
  })

  it('refuses any address that is not the exact shape of its role or not under its key', async () => {
    for (const media of [
      { ...thumbnail, role: 'frame' as const },
      { ...frame, role: 'thumbnail' as const },
      { ...avatar, role: 'image' as const },
      { ...thumbnail, key: 'otherothero/thumbnail' },
      { ...thumbnail, url: `${thumbnail.url}?x=1` },
      { ...thumbnail, url: thumbnail.url.replace('i.ytimg.com', 'i9.ytimg.com') },
      { ...thumbnail, url: thumbnail.url.replace('https:', 'http:') },
      { ...avatar, url: avatar.url.replace('yt3.ggpht.com', 'lh3.googleusercontent.com') },
      { ...avatar, key: 'avatar/someoneelse0000000' },
    ]) {
      const { fetch, calls } = upstream()
      expect(await fetchYouTubeImage(media, fetch), media.url).toEqual({
        ok: false,
        status: 409,
        reason: 'The image is at an address the site does not copy from.',
      })
      expect(calls).toEqual([])
    }
  })

  it('follows no redirect for a video’s pictures, and an avatar only to the same avatar', async () => {
    for (const target of [thumbnailUrl(ID, 'hqdefault'), 'https://i.ytimg.com/evil.jpg']) {
      const { fetch, calls } = upstream(redirect(target))
      expect(await fetchYouTubeImage(thumbnail, fetch)).toEqual({
        ok: false,
        status: 502,
        reason: 'YouTube sent the request on to an address the site does not copy from.',
      })
      expect(calls).toHaveLength(1)
    }
    const same = avatarAt(240).replace('yt3.ggpht.com', 'yt3.googleusercontent.com')
    const moved = upstream(redirect(same), ok(PNG, 'image/png'))
    expect(await fetchYouTubeImage(avatar, moved.fetch)).toMatchObject({
      ok: true,
      type: 'image/png',
    })
    expect(moved.calls.map((c) => c.url)).toEqual([avatar.url, same])
    for (const target of [
      avatarAt(240).replace('testchannelavatarpath00', 'someoneelseavatar000'),
      `${same}?x=1`,
      'https://evil.example/a.jpg',
    ]) {
      const { fetch, calls } = upstream(redirect(target))
      expect(await fetchYouTubeImage(avatar, fetch)).toEqual({
        ok: false,
        status: 502,
        reason: 'YouTube sent the request on to an address the site does not copy from.',
      })
      expect(calls).toHaveLength(1)
    }
  })

  it('copies a Short YouTube has no frame for from its thumbnail, of the same video only', async () => {
    const { fetch, calls } = upstream(missing(), ok(JPEG))
    expect(await fetchYouTubeImage(frame, fetch)).toMatchObject({ ok: true })
    expect(calls.map((c) => c.url)).toEqual([frame.url, thumbnailUrl(ID, 'hqdefault')])
    // Without a fallback, with one of another video or of another shape: the frame is gone.
    for (const fallback of [
      undefined,
      thumbnailUrl('otherotherx', 'hqdefault'),
      'https://evil.example/x.jpg',
    ]) {
      const { fetch, calls } = upstream(missing())
      expect(await fetchYouTubeImage({ ...frame, fallback }, fetch)).toEqual({
        ok: false,
        status: 502,
        reason:
          'YouTube no longer has this image; the video may have been deleted or made private there.',
      })
      expect(calls).toHaveLength(1)
    }
    // Neither there: gone. A thumbnail has no fallback.
    expect(await fetchYouTubeImage(frame, upstream(missing(), missing()).fetch)).toMatchObject({
      ok: false,
      status: 502,
    })
    // Only a frame has one, and only a thumbnail is one.
    for (const media of [
      { ...thumbnail, fallback: thumbnailUrl(ID, 'hqdefault') },
      { ...frame, fallback: frame.url },
    ]) {
      const plain = upstream(missing())
      expect(await fetchYouTubeImage(media, plain.fetch)).toMatchObject({ ok: false, status: 502 })
      expect(plain.calls).toHaveLength(1)
    }
  })

  it('takes raster images only, decided from the bytes, and no more than the limit', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    for (const [body, type] of [
      [svg, 'image/svg+xml'],
      [svg, 'image/jpeg'],
      [JPEG, 'text/html'],
      [webpHeader.lossy(10, 10), 'image/jpeg'],
    ] as const) {
      expect(await fetchYouTubeImage(thumbnail, upstream(ok(body, type)).fetch)).toMatchObject({
        ok: false,
        status: 415,
        reason: 'YouTube did not send a JPEG, PNG, WebP or GIF image.',
      })
    }
    const big = new Uint8Array(20_000)
    big.set(JPEG)
    expect(
      await fetchYouTubeImage(thumbnail, upstream(ok(big)).fetch, { maxBytes: 10_000 })
    ).toMatchObject({ ok: false, status: 413 })
  })

  it('says when YouTube fails or does not answer in time', async () => {
    expect(
      await fetchYouTubeImage(thumbnail, upstream(new Response(null, { status: 503 })).fetch)
    ).toEqual({
      ok: false,
      status: 502,
      reason: 'YouTube answered with an error (HTTP 503). Try again later.',
    })
    const hanging = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init!.signal!.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          })
        )
    ) as unknown as typeof fetch
    expect(await fetchYouTubeImage(thumbnail, hanging, { timeoutMs: 50 })).toEqual({
      ok: false,
      status: 504,
      reason: 'YouTube did not answer within 0.05 seconds. Try again later.',
    })
  })
})
