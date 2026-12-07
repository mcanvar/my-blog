'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { z } from 'zod'
import { changeProblems, trailsTouched } from '@/lib/admin/timeline'
import { requireAdmin } from '@/lib/auth/admin'
import { adminRepository } from '@/lib/data/admin'
import { CACHE_TAGS } from '@/lib/data/public'
import { CARD_SIZES } from '@/lib/trail'
import { TrailItemChangeRefused, type TrailItemPatch } from '@/lib/trail/moderation'
import { LOCALES, type Locale } from '@/lib/types'

export type TimelineActionResult = { ok: boolean; error?: string }

/** A ceiling against junk only: the rules apply the real limits, with reasons the owner can read. */
const TEXT_MAX = 5000

const idSchema = z.string().min(1).max(300)
const captionsSchema = z.strictObject({
  title: z.string().max(TEXT_MAX).nullable(),
  place: z.string().max(TEXT_MAX).nullable(),
  alts: z.array(z.string().max(TEXT_MAX)).max(100),
})
const patchSchema = z.strictObject({
  status: z.enum(['PENDING', 'APPROVED', 'HIDDEN']).optional(),
  size: z.enum(CARD_SIZES).optional(),
  locales: z.array(z.enum(LOCALES)).min(1).max(LOCALES.length).optional(),
  captions: z.partialRecord(z.enum(LOCALES), captionsSchema).optional(),
})

/**
 * The trail's cached data and the pages that show it. Pages are named by the routes behind the
 * locale rewrite (`/` is served by `/tr`); a trail's later pages only by their route pattern.
 * The tag expires at once: something hidden must not be served one more time.
 */
function refreshTrails(locales: Locale[]) {
  if (locales.length === 0) return
  updateTag(CACHE_TAGS.trail)
  for (const locale of locales) revalidatePath(`/${locale}`)
  revalidatePath('/[locale]/page/[page]', 'page')
}

/** Approve, hide, return to pending, or change size, trails and a photo's words, in one go. */
export async function updateTrailItemAction(
  id: string,
  patch: TrailItemPatch
): Promise<TimelineActionResult> {
  await requireAdmin()
  const parsedId = idSchema.safeParse(id)
  const parsed = patchSchema.safeParse(patch)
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

/** Forgets the item. A source that still has it may bring it back as pending; hiding keeps it off. */
export async function deleteTrailItemAction(id: string): Promise<TimelineActionResult> {
  await requireAdmin()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return { ok: false, error: 'This item is not valid.' }
  const repo = await adminRepository()
  const item = await repo.getTrailItem(parsedId.data)
  if (!item) return { ok: true }
  await repo.deleteTrailItem(item.id)
  if (item.status === 'APPROVED') refreshTrails(item.locales)
  return { ok: true }
}
