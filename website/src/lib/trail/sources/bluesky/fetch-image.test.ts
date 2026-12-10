import { describe, expect, it, vi } from 'vitest'
import { at, OTHER, OWNER } from '@/test/bluesky'
import { bytes, JPEG, PNG, webpHeader } from '@/test/webp'
import type { RemoteMedia } from '../../copies'
import { fetchSourceImage, MAX_REDIRECTS } from './fetch-image'
import { blueskyMediaKey } from './urls'

/*
 * The server fetches what an item names, and only that. Each test is something an attacker or a
 * broken upstream could try; the stubbed `fetch` records every request the server would make.
 */

function remote(role: RemoteMedia['role'], url: string): RemoteMedia {
  return { role, url, key: blueskyMediaKey(url) ?? 'did:plc:none/none' }
}
const image = remote('image', at.image('photo'))
const avatar = remote('avatar', at.avatar('me'))
const thumb = remote('link-thumb', at.thumb('card'))
const still = remote('video-still', at.still('clip'))
const stillTarget = (key = still.key) => `https://video.cdn.bsky.app/hls/${key}/thumbnail.jpg`

type Answer = Response | (() => Response | Promise<Response>)

/** A `fetch` that answers each request in turn and records what was asked. */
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

const ok = (body: Uint8Array, type: string | null, headers: Record<string, string> = {}) =>
  new Response(new Uint8Array(body), {
    status: 200,
    headers: { ...(type ? { 'content-type': type } : {}), ...headers },
  })
const redirect = (location: string, status = 302) =>
  new Response(null, { status, headers: { location } })

describe('fetching an image of an item from Bluesky', () => {
  it('fetches the exact address once, without credentials or referrer, redirects by hand', async () => {
    const { fetch, calls } = upstream(ok(webpHeader.lossy(10, 10), 'image/webp'))
    const result = await fetchSourceImage(image, fetch)
    expect(result).toMatchObject({ ok: true, type: 'image/webp' })
    expect(calls.map((c) => c.url)).toEqual([image.url])
    const { init } = calls[0]!
    expect(init).toMatchObject({
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
    expect(Object.keys(init.headers as Record<string, string>)).toEqual(['accept'])
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('follows a video still to video.cdn.bsky.app for the same blob, as Bluesky does', async () => {
    const { fetch, calls } = upstream(redirect(stillTarget()), ok(JPEG, 'application/octet-stream'))
    expect(await fetchSourceImage(still, fetch)).toMatchObject({ ok: true, type: 'image/jpeg' })
    expect(calls.map((c) => c.url)).toEqual([still.url, stillTarget()])
  })

  it('fetches nothing that is not the exact shape of the image’s role', async () => {
    const bad: RemoteMedia[] = [
      { ...image, url: image.url.replace('https:', 'http:') },
      { ...image, url: `${image.url}?x=1` },
      { ...image, url: image.url.replace('cdn.bsky.app', 'cdn.bsky.app.evil.example') },
      { ...image, url: 'https://169.254.169.254/latest/meta-data/' },
      { ...image, url: avatar.url, key: avatar.key },
      { ...avatar, url: image.url, key: image.key },
      { ...still, url: stillTarget() },
      { ...image, key: avatar.key },
      { ...image, role: 'unknown' as RemoteMedia['role'] },
    ]
    for (const media of bad) {
      const { fetch, calls } = upstream()
      expect(await fetchSourceImage(media, fetch), media.url).toMatchObject({
        ok: false,
        status: 409,
      })
      expect(calls).toEqual([])
    }
  })

  it('follows no redirect for avatars, images and link-card images', async () => {
    for (const media of [image, avatar, thumb]) {
      for (const status of [301, 302, 303, 307, 308]) {
        const { fetch, calls } = upstream(redirect(media.url.replace('feed_', 'other_'), status))
        expect(await fetchSourceImage(media, fetch)).toEqual({
          ok: false,
          status: 502,
          reason: 'Bluesky sent the request on to an address the site does not copy from.',
        })
        expect(calls).toHaveLength(1)
      }
    }
  })

  it('follows a still’s redirect only to its own blob on video.cdn.bsky.app, plainly', async () => {
    const other = blueskyMediaKey(at.still('other-clip'))!
    for (const location of [
      stillTarget(other),
      stillTarget(still.key.replace(OWNER, OTHER)),
      stillTarget().replace('https:', 'http:'),
      stillTarget().replace('video.cdn.bsky.app', 'video.cdn.bsky.app:8443'),
      stillTarget().replace('https://', 'https://user:pass@'),
      `${stillTarget()}?redirect=https://evil.example/`,
      `${stillTarget()}#x`,
      stillTarget().replace('video.cdn.bsky.app', 'localhost'),
      stillTarget().replace('video.cdn.bsky.app', '127.0.0.1'),
      stillTarget().replace('video.cdn.bsky.app', 'evil.example'),
      stillTarget().replace('/hls/', '/hls/../../admin/'),
      'https://169.254.169.254/latest/meta-data/',
      'file:///etc/passwd',
      '/watch/elsewhere/thumbnail.jpg',
      '//evil.example/x.jpg',
      'http://[::1]/',
      '',
    ]) {
      const { fetch, calls } = upstream(redirect(location))
      expect(await fetchSourceImage(still, fetch), location).toMatchObject({
        ok: false,
        status: 502,
      })
      expect(calls, location).toHaveLength(1)
    }
    const { fetch, calls } = upstream(new Response(null, { status: 302 }))
    expect(await fetchSourceImage(still, fetch)).toMatchObject({ ok: false, status: 502 })
    expect(calls).toHaveLength(1)
  })

  it(`stops after ${MAX_REDIRECTS} redirects`, async () => {
    const { fetch, calls } = upstream(
      redirect(stillTarget()),
      redirect(stillTarget()),
      redirect(stillTarget()),
      ok(JPEG, 'image/jpeg')
    )
    expect(await fetchSourceImage(still, fetch)).toEqual({
      ok: false,
      status: 502,
      reason: 'Bluesky sent the request on too many times. Try again later.',
    })
    expect(calls).toHaveLength(MAX_REDIRECTS + 1)
  })

  it('says when Bluesky no longer has the image, and when it fails', async () => {
    for (const status of [404, 410]) {
      const { fetch } = upstream(new Response('video not found', { status }))
      expect(await fetchSourceImage(image, fetch)).toEqual({
        ok: false,
        status: 502,
        reason: 'Bluesky no longer has this image; it may have been deleted there.',
      })
    }
    for (const status of [204, 206, 304, 400, 401, 403, 429, 500, 503]) {
      const { fetch } = upstream(new Response(null, { status }))
      expect(await fetchSourceImage(image, fetch), String(status)).toEqual({
        ok: false,
        status: 502,
        reason: `Bluesky answered with an error (HTTP ${status}). Try again later.`,
      })
    }
  })

  it('takes JPEG, PNG, WebP and GIF, judged by the bytes', async () => {
    for (const [body, type] of [
      [JPEG, 'image/jpeg'],
      [PNG, 'image/png'],
      [webpHeader.extended(10, 10), 'image/webp'],
      [bytes('GIF89a', Array(20).fill(0)), 'image/gif'],
    ] as const) {
      for (const declared of [type, `${type}; charset=binary`, 'application/octet-stream']) {
        const { fetch } = upstream(ok(body, declared))
        const result = await fetchSourceImage(image, fetch)
        expect(result, declared).toMatchObject({ ok: true, type })
        if (result.ok) expect([...result.bytes]).toEqual([...body])
      }
    }
  })

  it('refuses SVG, HTML and anything the bytes and the declared type disagree on', async () => {
    const svg = bytes('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')
    const html = bytes('<!doctype html><script>alert(1)</script>')
    for (const [body, declared] of [
      [svg, 'image/svg+xml'],
      [svg, 'application/octet-stream'],
      [svg, 'image/png'],
      [html, 'text/html'],
      [html, 'image/jpeg'],
      [JPEG, 'text/html'],
      [JPEG, 'image/svg+xml'],
      [JPEG, 'image/png'],
      [PNG, 'image/webp'],
      [JPEG, null],
      [JPEG, 'image/avif'],
      [new Uint8Array(), 'image/jpeg'],
    ] as const) {
      const { fetch } = upstream(ok(body, declared))
      expect(await fetchSourceImage(image, fetch), `${declared}`).toEqual({
        ok: false,
        status: 415,
        reason: 'Bluesky did not send a JPEG, PNG, WebP or GIF image.',
      })
    }
  })

  it('reads nothing of an answer that does not say it is an image', async () => {
    let pulled = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        controller.enqueue(JPEG)
      },
    })
    const { fetch } = upstream(new Response(endless, { headers: { 'content-type': 'text/html' } }))
    expect(await fetchSourceImage(image, fetch)).toMatchObject({ ok: false, status: 415 })
    expect(pulled).toBeLessThanOrEqual(1)
  })

  it('counts the size from the stream, whatever the header says, and stops reading', async () => {
    let pulled = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        controller.enqueue(pulled === 1 ? JPEG : new Uint8Array(1024))
      },
    })
    const { fetch } = upstream(
      new Response(endless, { headers: { 'content-type': 'image/jpeg', 'content-length': '64' } })
    )
    expect(await fetchSourceImage(image, fetch, { maxBytes: 10_000 })).toEqual({
      ok: false,
      status: 413,
      reason: expect.stringMatching(
        /^The image is larger than .* MB, more than the site copies\.$/
      ),
    })
    expect(pulled).toBeLessThan(15)

    // A header that claims too much is not what decides.
    const small = upstream(ok(JPEG, 'image/jpeg', { 'content-length': String(10 ** 9) }))
    expect(await fetchSourceImage(image, small.fetch, { maxBytes: 10_000 })).toMatchObject({
      ok: true,
    })
  })

  it('gives up after its deadline, and when Bluesky cannot be reached', async () => {
    const hanging = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
        )
    ) as unknown as typeof fetch
    const started = Date.now()
    expect(await fetchSourceImage(image, hanging, { timeoutMs: 50 })).toEqual({
      ok: false,
      status: 504,
      reason: 'Bluesky did not answer within 0.05 seconds. Try again later.',
    })
    expect(Date.now() - started).toBeLessThan(2000)

    const slowBody = new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(JPEG) })
    const { fetch } = upstream(
      () => new Response(slowBody, { headers: { 'content-type': 'image/jpeg' } })
    )
    expect(await fetchSourceImage(image, fetch, { timeoutMs: 50 })).toMatchObject({ status: 504 })

    const offline = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect(await fetchSourceImage(image, offline)).toEqual({
      ok: false,
      status: 502,
      reason: 'Bluesky could not be reached. Try again later.',
    })
  })
})
