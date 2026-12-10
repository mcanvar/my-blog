import { MEDIA_CACHE_CONTROL } from '../content/media'
import type { MediaBucket } from '../media/bucket'
import { WEBP_HEADER_BYTES, webpSize } from '../media/image-bytes'
import { MAX_UPLOAD_BYTES } from '../media/paths'
import type { MediaCopy, RemoteMedia } from './copies'
import { copyPathSize, copyPlan } from './copy-files'
import type { TrailItem } from './item'

export type CopyCheck = { ok: true; copy: MediaCopy } | { ok: false; reason: string }

const fail = (reason: string): CopyCheck => ({ ok: false, reason })

/**
 * Whether `path` is the copy of `media` the site names for it, at a size the site copies it at,
 * with every file in the bucket stored as the uploads store them and holding a WebP image of the
 * size its name says. The copy's size comes from that name, which the server gave, and the file's
 * own header; nothing the browser says about it is taken.
 */
export async function checkCopy(
  bucket: Pick<MediaBucket, 'peek'>,
  item: Pick<TrailItem, 'id' | 'entry'>,
  media: Pick<RemoteMedia, 'key' | 'role'>,
  path: string
): Promise<CopyCheck> {
  const size = copyPathSize(path)
  const plan = size ? copyPlan(item, media, size) : null
  if (!size || !plan || plan.path !== path) return fail('the copy is not where the site keeps it')
  const objects = await Promise.all(
    plan.files.map((file) => bucket.peek(file.path, WEBP_HEADER_BYTES))
  )
  for (const [i, file] of plan.files.entries()) {
    const object = objects[i]
    const what = i === 0 ? 'the copy' : `its ${file.width}-pixel copy`
    if (!object) return fail(`${what} is not on the site`)
    if (
      object.contentType !== 'image/webp' ||
      object.cacheControl !== MEDIA_CACHE_CONTROL ||
      object.size < 1 ||
      object.size > MAX_UPLOAD_BYTES
    )
      return fail(`${what} is not stored the way the site stores images`)
    const real = webpSize(object.head)
    if (!real) return fail(`${what} is not a WebP image`)
    const height = Math.round((size.height * file.width) / size.width)
    if (real.width !== file.width || Math.abs(real.height - height) > (i === 0 ? 0 : 1))
      return fail(`${what} is ${real.width}×${real.height} pixels, not the size it was made for`)
  }
  return { ok: true, copy: { src: path, width: size.width, height: size.height } }
}
