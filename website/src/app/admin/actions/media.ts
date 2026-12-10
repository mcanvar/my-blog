'use server'

import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { mediaBaseUrl } from '@/lib/amplify/outputs'
import { requireAdmin } from '@/lib/auth/admin'
import { isVariantPath, resolveMediaUrl } from '@/lib/content/media'
import { mediaBucket } from '@/lib/media/bucket'
import { isMediaObjectPath, mediaFilesFor, planUpload } from '@/lib/media/paths'
import { isTrailMediaPath } from '@/lib/trail/copy-files'
import type { MediaItem } from '@/lib/types'

export interface PresignedUpload {
  path: string
  width: number
  url: string
  fields: Record<string, string>
}

export type CreateUploadResult =
  { ok: true; path: string; uploads: PresignedUpload[] } | { ok: false; error: string }

const uploadSchema = z.object({
  name: z.string().max(200),
  width: z.number().int(),
  height: z.number().int(),
})

/**
 * Presigned POSTs for one image and its responsive copies. Each allows exactly one key under
 * media/, WebP only, at most 10 MB, with the immutable cache header, for five minutes.
 */
export async function createUploadAction(input: {
  name: string
  width: number
  height: number
}): Promise<CreateUploadResult> {
  await requireAdmin()
  const parsed = uploadSchema.safeParse(input)
  const plan = parsed.success ? planUpload(parsed.data, new Date(), randomUUID().slice(0, 6)) : null
  if (!plan) return { ok: false, error: 'Images can be at most 2000 px wide.' }

  const bucket = await mediaBucket()
  const uploads = await Promise.all(
    plan.files.map(async (file) => ({ ...file, ...(await bucket.presign(file.path)) }))
  )
  return { ok: true, path: plan.path, uploads }
}

/** Images uploaded for posts. Copies of trail items' images are kept with their items instead. */
export async function listMediaAction(): Promise<MediaItem[]> {
  await requireAdmin()
  const objects = await (await mediaBucket()).list('/media/')
  return (
    objects
      // Responsive copies (….w640.webp) belong to their original and are not listed separately.
      .filter(({ path }) => !path.endsWith('/') && !isVariantPath(path) && !isTrailMediaPath(path))
      .map(({ path, size, lastModified }) => ({
        path,
        url: resolveMediaUrl(path, mediaBaseUrl),
        size,
        lastModified,
      }))
      .sort((a, b) => (b.lastModified ?? '').localeCompare(a.lastModified ?? ''))
  )
}

/** Deletes an image and its responsive copies. The bucket is versioned: recoverable for 30 days. */
export async function deleteMediaAction(path: string): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin()
  if (typeof path !== 'string' || !isMediaObjectPath(path)) {
    return { ok: false, error: 'Not a media file.' }
  }
  if (isTrailMediaPath(path)) {
    return { ok: false, error: 'Images of trail items are deleted with their item, in the inbox.' }
  }
  try {
    await (await mediaBucket()).remove(mediaFilesFor(path))
  } catch {
    return { ok: false, error: 'Delete failed. Try again.' }
  }
  return { ok: true }
}
