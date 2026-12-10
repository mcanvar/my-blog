import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { MEDIA_CACHE_CONTROL } from '../../content/media'
import type { MediaBucket, StoredObject } from '../../media/bucket'
import { isMediaObjectPath, MAX_UPLOAD_BYTES } from '../../media/paths'

/*
 * The media bucket with fixtures: objects in memory for as long as the dev server runs. A presigned
 * POST goes to /admin/fixture-bucket, which accepts exactly what S3 would under the same policy
 * (one key, WebP, the cache header, 1 byte to 10 MB, five minutes), and /media/… serves what was
 * stored, as the CDN would. Only `next dev` with fixtures answers on those routes.
 */

export const FIXTURE_UPLOAD_URL = '/admin/fixture-bucket'
const LIFETIME_MS = 300_000

interface FixtureObject {
  bytes: Uint8Array<ArrayBuffer>
  contentType: string
  cacheControl: string
  lastModified: string
}

const globalBucket = globalThis as typeof globalThis & {
  __blogFixtureMedia?: { objects: Map<string, FixtureObject>; secret: Buffer }
}

function state() {
  globalBucket.__blogFixtureMedia ??= { objects: new Map(), secret: randomBytes(32) }
  return globalBucket.__blogFixtureMedia
}

const sign = (policy: string) => createHmac('sha256', state().secret).update(policy).digest('hex')
const keyOf = (path: string) => path.replace(/^\//, '')

/** A stored object, by its site path. */
export function fixtureMediaObject(path: string): FixtureObject | null {
  return state().objects.get(path) ?? null
}

export const fixtureMediaBucket: MediaBucket = {
  async presign(path) {
    const key = keyOf(path)
    const policy = Buffer.from(JSON.stringify({ key, expires: Date.now() + LIFETIME_MS })).toString(
      'base64url'
    )
    return {
      url: FIXTURE_UPLOAD_URL,
      fields: {
        key,
        'Content-Type': 'image/webp',
        'Cache-Control': MEDIA_CACHE_CONTROL,
        Policy: policy,
        Signature: sign(policy),
      },
    }
  },
  async peek(path, bytes): Promise<StoredObject | null> {
    const object = fixtureMediaObject(path)
    if (!object) return null
    return {
      contentType: object.contentType,
      cacheControl: object.cacheControl,
      size: object.bytes.byteLength,
      head: object.bytes.slice(0, bytes),
    }
  },
  async list(prefix) {
    return [...state().objects]
      .filter(([path]) => path.startsWith(prefix))
      .map(([path, object]) => ({
        path,
        size: object.bytes.byteLength,
        lastModified: object.lastModified,
      }))
  },
  async remove(paths) {
    for (const path of paths) state().objects.delete(path)
  },
}

const field = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === 'string' ? value : null
}

/** Stores an upload the way S3 takes a presigned POST; the reason when S3 would refuse it. */
export async function acceptFixtureUpload(form: FormData): Promise<string | null> {
  const policy = field(form, 'Policy') ?? ''
  const signature = Buffer.from(field(form, 'Signature') ?? '')
  const expected = Buffer.from(sign(policy))
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected))
    return 'SignatureDoesNotMatch'
  const { key, expires } = JSON.parse(Buffer.from(policy, 'base64url').toString()) as {
    key: string
    expires: number
  }
  if (Date.now() > expires) return 'AccessDenied: Invalid according to Policy: Policy expired.'
  if (field(form, 'key') !== key || !isMediaObjectPath(`/${key}`))
    return 'AccessDenied: Invalid according to Policy: Policy Condition failed: key'
  if (field(form, 'Content-Type') !== 'image/webp')
    return 'AccessDenied: Invalid according to Policy: Policy Condition failed: Content-Type'
  if (field(form, 'Cache-Control') !== MEDIA_CACHE_CONTROL)
    return 'AccessDenied: Invalid according to Policy: Policy Condition failed: Cache-Control'
  const file = form.get('file')
  if (!(file instanceof Blob)) return 'InvalidArgument: POST requires exactly one file upload'
  if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) return 'EntityTooLarge'
  state().objects.set(`/${key}`, {
    bytes: new Uint8Array(await file.arrayBuffer()),
    contentType: 'image/webp',
    cacheControl: MEDIA_CACHE_CONTROL,
    lastModified: new Date().toISOString(),
  })
  return null
}
