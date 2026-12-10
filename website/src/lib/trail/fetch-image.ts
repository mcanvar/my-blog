import { rasterType, RASTER_TYPES, type RasterType } from '../media/image-bytes'

/*
 * The server's only way to a source's images: one image at an address the caller has checked
 * against the exact shapes its source allows. Nothing a request says is fetched.
 */

/** The sources' largest images are under 2 MB; an answer stays well within a Lambda's 6 MB. */
export const SOURCE_IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const SOURCE_IMAGE_TIMEOUT_MS = 15_000
export const MAX_REDIRECTS = 2

const REDIRECTS = new Set([301, 302, 303, 307, 308])
const ACCEPT = 'image/webp,image/png,image/jpeg;q=0.9,image/gif;q=0.8'

export type SourceImage =
  | { ok: true; bytes: Uint8Array; type: RasterType }
  | { ok: false; status: 409 | 413 | 415 | 502 | 504; reason: string }

/** The source has no image at the address (404 or 410): the caller says what that means. */
export interface Gone {
  ok: false
  gone: true
}

export interface ImageHost {
  /** The source's name, in what the owner reads. */
  name: string
  /** True when the source may send the request on to `url`. */
  redirect(url: URL): boolean
}

export const failImage = (status: Extract<SourceImage, { ok: false }>['status'], reason: string) =>
  ({ ok: false, status, reason }) as const

/** An https address on the default port, without credentials, query or fragment. */
export function isPlain(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === ''
  )
}

class TooLarge extends Error {}

/** The body, counted as it arrives, until the deadline: never more than `max` bytes are held. */
async function readAtMost(
  body: ReadableStream<Uint8Array> | null,
  max: number,
  signal: AbortSignal
) {
  if (!body) return new Uint8Array()
  const reader = body.getReader()
  const stopped = new Promise<never>((_, reject) => {
    const stop = () => reject(new DOMException('The deadline passed.', 'AbortError'))
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop, { once: true })
  })
  stopped.catch(() => {})
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), stopped])
      if (done) break
      total += value.byteLength
      if (total > max) throw new TooLarge()
      chunks.push(value)
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

/** The declared type, without parameters; what it may be for a raster image, or undefined. */
function declaredType(response: Response): string | undefined {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  if (type === 'application/octet-stream') return type
  return RASTER_TYPES.includes(type as RasterType) ? type : undefined
}

/**
 * The bytes of the image at `address`, or why not in words the owner can act on. Rules: https
 * only; redirects followed by hand, at most two, each to an address `host` allows; one deadline
 * for everything; at most `maxBytes`, counted from the stream; and only JPEG, PNG, WebP or GIF,
 * decided from the bytes, under a declared type that is that type or none in particular (Bluesky's
 * video host says `application/octet-stream`).
 */
export async function fetchImage(
  address: string,
  host: ImageHost,
  fetchImpl: typeof fetch,
  { maxBytes = SOURCE_IMAGE_MAX_BYTES, timeoutMs = SOURCE_IMAGE_TIMEOUT_MS } = {}
): Promise<SourceImage | Gone> {
  const { name } = host
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let url = new URL(address)
    if (!isPlain(url))
      return failImage(409, 'The image is at an address the site does not copy from.')
    for (let redirects = 0; ; redirects++) {
      const response = await fetchImpl(url.href, {
        method: 'GET',
        redirect: 'manual',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: { accept: ACCEPT },
        signal: controller.signal,
      })
      if (REDIRECTS.has(response.status)) {
        await response.body?.cancel().catch(() => {})
        if (redirects >= MAX_REDIRECTS)
          return failImage(502, `${name} sent the request on too many times. Try again later.`)
        let next: URL | null = null
        try {
          next = new URL(response.headers.get('location') ?? '', url)
        } catch {}
        if (!next || !isPlain(next) || !host.redirect(next))
          return failImage(
            502,
            `${name} sent the request on to an address the site does not copy from.`
          )
        url = next
        continue
      }
      if (response.status === 404 || response.status === 410) {
        await response.body?.cancel().catch(() => {})
        return { ok: false, gone: true }
      }
      if (response.status !== 200) {
        await response.body?.cancel().catch(() => {})
        return failImage(
          502,
          `${name} answered with an error (HTTP ${response.status}). Try again later.`
        )
      }
      const declared = declaredType(response)
      if (!declared) {
        await response.body?.cancel().catch(() => {})
        return failImage(415, `${name} did not send a JPEG, PNG, WebP or GIF image.`)
      }
      const bytes = await readAtMost(response.body, maxBytes, controller.signal)
      const type = rasterType(bytes)
      if (!type || (declared !== 'application/octet-stream' && declared !== type))
        return failImage(415, `${name} did not send a JPEG, PNG, WebP or GIF image.`)
      return { ok: true, bytes, type }
    }
  } catch (error) {
    if (error instanceof TooLarge)
      return failImage(
        413,
        `The image is larger than ${maxBytes / 1024 / 1024} MB, more than the site copies.`
      )
    if (controller.signal.aborted)
      return failImage(
        504,
        `${name} did not answer within ${timeoutMs / 1000} seconds. Try again later.`
      )
    return failImage(502, `${name} could not be reached. Try again later.`)
  } finally {
    clearTimeout(timer)
  }
}
