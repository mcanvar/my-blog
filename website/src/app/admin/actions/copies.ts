'use server'

import { z } from 'zod'
import { changeProblems, trailsTouched } from '@/lib/admin/timeline'
import { inboxPatchSchema, itemIdSchema } from '@/lib/admin/timeline-input'
import { refreshTrails } from '@/lib/admin/refresh-trails'
import { requireAdmin } from '@/lib/auth/admin'
import { adminRepository } from '@/lib/data/admin'
import { mediaBucket, type PresignedPost } from '@/lib/media/bucket'
import { copyableMedia, isCopyKey, uncopiedMedia, type MediaCopies } from '@/lib/trail/copies'
import { checkCopy } from '@/lib/trail/copy-check'
import { copyPlan } from '@/lib/trail/copy-files'
import { mediaName, TrailItemChangeRefused, type TrailItemPatch } from '@/lib/trail/moderation'

/*
 * Copying an item's images to the site, for the inbox: the browser fetches each image through
 * /admin/timeline/source-image, re-encodes it and uploads it with the presigned POSTs made here;
 * then the copies are checked in the bucket and recorded, with the approval when there is one, in
 * one update. Each action asks for the bucket's credentials once.
 */

export interface CopyUpload extends PresignedPost {
  path: string
  width: number
}

export type CopyTarget =
  | { key: string; path: string; present: true }
  | { key: string; path: string; present: false; uploads: CopyUpload[] }

export type PresignCopiesResult = { ok: true; images: CopyTarget[] } | { ok: false; error: string }

export type RecordCopiesResult =
  { ok: true; approved: boolean; recorded: number } | { ok: false; error: string; recorded: number }

/** At most four images, a link card's image or a video's still, and two avatars, with room. */
const MAX_IMAGES = 12

const keySchema = z.string().max(400).refine(isCopyKey)
const unique = <T extends { key: string }>(list: T[]) =>
  new Set(list.map((entry) => entry.key)).size === list.length

const sizesSchema = z
  .array(z.strictObject({ key: keySchema, width: z.number().int(), height: z.number().int() }))
  .min(1)
  .max(MAX_IMAGES)
  .refine(unique)

const copiesSchema = z
  .array(z.strictObject({ key: keySchema, path: z.string().max(512) }))
  .max(MAX_IMAGES)
  .refine(unique)

const NOT_VALID = 'This copy is not valid. Reload the page and try again.'

/**
 * Presigned POSTs for the images of one item that have no copy yet, at the sizes the browser
 * made them: the server names every file, from the item and the image's key, and allows exactly
 * those, WebP only, with the upload limits and cache header. An image whose files are already on
 * the site (an avatar another item copied) gets no upload; it is recorded as it is. A YouTube
 * item's images include the picture of the other kind of card, for the owner's correction.
 */
export async function presignCopiesAction(
  id: string,
  images: { key: string; width: number; height: number }[]
): Promise<PresignCopiesResult> {
  await requireAdmin()
  const parsedId = itemIdSchema.safeParse(id)
  const parsed = sizesSchema.safeParse(images)
  if (!parsedId.success || !parsed.success) return { ok: false, error: NOT_VALID }
  const item = await (await adminRepository()).getTrailItem(parsedId.data)
  if (!item) return { ok: false, error: 'This item no longer exists.' }
  const missing = uncopiedMedia(item.entry, item.copies)
  if (!missing) return { ok: false, error: changeProblems(item, { status: 'APPROVED' }).join(' ') }

  const plans = []
  for (const { key, width, height } of parsed.data) {
    const media = missing.find((m) => m.key === key)
    if (!media)
      return { ok: false, error: 'An image is already copied or not part of this item. Reload.' }
    const plan = copyPlan(item, media, { width, height })
    if (!plan) {
      return {
        ok: false,
        error: `Cannot copy ${mediaName(media)}: at ${width}×${height} pixels it is too small or too large to copy.`,
      }
    }
    plans.push({ media, plan })
  }

  const bucket = await mediaBucket()
  const targets = await Promise.all(
    plans.map(async ({ media, plan }): Promise<CopyTarget> => {
      const present = await checkCopy(bucket, item, media, plan.path)
      if (present.ok) return { key: media.key, path: plan.path, present: true }
      const uploads = await Promise.all(
        plan.files.map(async (file) => ({ ...file, ...(await bucket.presign(file.path)) }))
      )
      return { key: media.key, path: plan.path, present: false, uploads }
    })
  )
  return { ok: true, images: targets }
}

/**
 * Records the copies the browser made, after checking each in the bucket (see `checkCopy`), and
 * approves the item in the same update when `approve` holds the owner's other changes (or, with
 * `then` 'save', makes those changes without approving: an approved YouTube item made another
 * kind of card, whose new picture this copied). A copy that fails its check is not recorded and
 * the item is not changed; the copies that pass are recorded all the same, so trying again only
 * copies what is still missing.
 */
export async function recordCopiesAction(
  id: string,
  copies: { key: string; path: string }[],
  approve: TrailItemPatch | null,
  then: 'approve' | 'save' = 'approve'
): Promise<RecordCopiesResult> {
  await requireAdmin()
  const parsedId = itemIdSchema.safeParse(id)
  const parsed = copiesSchema.safeParse(copies)
  const change =
    approve === null ? null : inboxPatchSchema.omit({ status: true }).safeParse(approve)
  if (
    !parsedId.success ||
    !parsed.success ||
    change?.success === false ||
    (then !== 'approve' && then !== 'save')
  )
    return { ok: false, error: NOT_VALID, recorded: 0 }
  const repo = await adminRepository()
  const item = await repo.getTrailItem(parsedId.data)
  if (!item) return { ok: false, error: 'This item no longer exists.', recorded: 0 }

  const media = copyableMedia(item.entry) ?? []
  const failed: string[] = []
  const checks: { image: (typeof media)[number]; path: string }[] = []
  for (const { key, path } of parsed.data) {
    const image = media.find((m) => m.key === key)
    if (!image) failed.push('A copy is of an image this item does not have.')
    else if (!item.copies?.[key]) checks.push({ image, path })
  }
  const verified: MediaCopies = {}
  if (checks.length > 0) {
    const bucket = await mediaBucket()
    const results = await Promise.all(
      checks.map(({ image, path }) => checkCopy(bucket, item, image, path))
    )
    results.forEach((result, i) => {
      const { image } = checks[i]!
      if (result.ok) verified[image.key] = result.copy
      else failed.push(`${capitalized(mediaName(image))}: ${result.reason}. Copy it again.`)
    })
  }
  const recorded = Object.keys(verified).length
  const copiesPatch: TrailItemPatch = recorded > 0 ? { copies: verified } : {}

  let refusal: string[] = []
  if (change?.success && failed.length === 0) {
    const approving = then === 'approve'
    const patch: TrailItemPatch = {
      ...change.data,
      ...copiesPatch,
      ...(approving ? { status: 'APPROVED' as const } : {}),
    }
    refusal = changeProblems(item, patch)
    if (refusal.length === 0) {
      try {
        await repo.updateTrailItem(item.id, patch)
        refreshTrails(trailsTouched(item, patch))
        return { ok: true, approved: approving, recorded }
      } catch (error) {
        if (!(error instanceof TrailItemChangeRefused)) throw error
        refusal = error.reasons
      }
    }
  }
  if (recorded > 0) {
    try {
      await repo.updateTrailItem(item.id, copiesPatch)
    } catch (error) {
      if (!(error instanceof TrailItemChangeRefused)) throw error
      return { ok: false, error: [...failed, ...error.reasons].join(' '), recorded: 0 }
    }
  }
  const problems = [...failed, ...refusal]
  if (problems.length > 0) return { ok: false, error: problems.join(' '), recorded }
  return { ok: true, approved: false, recorded }
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
