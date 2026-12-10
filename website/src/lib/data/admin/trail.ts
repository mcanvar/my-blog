import 'server-only'
import { withCopiesForPreview } from '../../trail/copies'
import type { ExternalEntry } from '../../trail/entry'
import { localizedEntry, TRAIL_ITEM_STATUSES, type TrailItemStatus } from '../../trail/item'
import { storedEntrySchema } from '../../trail/schemas'
import type { Locale } from '../../types'
import { adminRepository } from '.'

export interface TrailItemPreview {
  status: TrailItemStatus
  /**
   * As the card previews it: images not copied yet still at their source. When `problem` is set,
   * the entry as stored, which the card cannot render.
   */
  entry: ExternalEntry
  /** Why the stored entry cannot be shown at all; null when it can. */
  problem: string | null
}

/**
 * Every external item meant for the trail in `locale`, in any status, newest first, as that trail
 * would show it: what the card gallery shows.
 */
export async function listTrailPreviews(locale: Locale): Promise<TrailItemPreview[]> {
  const repo = await adminRepository()
  const lists = await Promise.all(TRAIL_ITEM_STATUSES.map((status) => repo.listTrailItems(status)))
  return lists
    .flat()
    .filter((item) => item.locales.includes(locale))
    .map((item) => {
      const entry = localizedEntry(item, locale)
      const result = storedEntrySchema.safeParse(entry)
      if (!result.success) {
        const problem = result.error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; ')
        return { status: item.status, entry: entry as ExternalEntry, problem }
      }
      return {
        status: item.status,
        entry: withCopiesForPreview(result.data, item.copies),
        problem: null,
      }
    })
    .sort((a, b) => Date.parse(b.entry.occurredAt) - Date.parse(a.entry.occurredAt))
}
