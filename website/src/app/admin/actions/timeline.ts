'use server'

import { changeProblems, trailsTouched } from '@/lib/admin/timeline'
import { inboxPatchSchema, itemIdSchema } from '@/lib/admin/timeline-input'
import { refreshTrails } from '@/lib/admin/refresh-trails'
import { requireAdmin } from '@/lib/auth/admin'
import { adminRepository } from '@/lib/data/admin'
import { mediaBucket } from '@/lib/media/bucket'
import { ownCopyFiles } from '@/lib/trail/copy-files'
import { TrailItemChangeRefused, type TrailItemPatch } from '@/lib/trail/moderation'

export type TimelineActionResult = { ok: boolean; error?: string }

/** Approve, hide, return to pending, or change size, trails and a photo's words, in one go. */
export async function updateTrailItemAction(
  id: string,
  patch: TrailItemPatch
): Promise<TimelineActionResult> {
  await requireAdmin()
  const parsedId = itemIdSchema.safeParse(id)
  const parsed = inboxPatchSchema.safeParse(patch)
  if (!parsedId.success || !parsed.success) return { ok: false, error: 'This change is not valid.' }
  const repo = await adminRepository()
  const item = await repo.getTrailItem(parsedId.data)
  if (!item) return { ok: false, error: 'This item no longer exists.' }
  const problems = changeProblems(item, parsed.data)
  if (problems.length > 0) return { ok: false, error: problems.join(' ') }
  try {
    await repo.updateTrailItem(item.id, parsed.data)
  } catch (error) {
    if (error instanceof TrailItemChangeRefused)
      return { ok: false, error: error.reasons.join(' ') }
    throw error
  }
  refreshTrails(trailsTouched(item, parsed.data))
  return { ok: true }
}

/**
 * Forgets the item, then deletes the files of its own images copied to the site (an avatar stays:
 * other items show it). A source that still has the item may bring it back as pending; hiding
 * keeps it off and keeps its images.
 */
export async function deleteTrailItemAction(id: string): Promise<TimelineActionResult> {
  await requireAdmin()
  const parsedId = itemIdSchema.safeParse(id)
  if (!parsedId.success) return { ok: false, error: 'This item is not valid.' }
  const repo = await adminRepository()
  const item = await repo.getTrailItem(parsedId.data)
  if (!item) return { ok: true }
  await repo.deleteTrailItem(item.id)
  if (item.status === 'APPROVED') refreshTrails(item.locales)
  const files = ownCopyFiles(item)
  if (files.length > 0) {
    try {
      await (await mediaBucket()).remove(files)
    } catch (error) {
      // The item is gone; its files stay on the site, referenced by nothing.
      console.error('deleteTrailItem: files not deleted', item.id, String(error))
      return {
        ok: true,
        error: 'The item is deleted, but its images could not be deleted from the site.',
      }
    }
  }
  return { ok: true }
}
