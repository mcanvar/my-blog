import 'server-only'
import type { ExternalEntry } from '../../trail/entry'
import { localizedEntry, TRAIL_ITEM_STATUSES, type TrailItemStatus } from '../../trail/item'
import { externalEntrySchema } from '../../trail/schemas'
import type { Locale } from '../../types'
import { adminRepository } from '.'

export interface TrailItemPreview {
  status: TrailItemStatus
  entry: ExternalEntry
  /** Why the schema rejects it (the trail would drop it); null when it passes. */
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
      const result = externalEntrySchema.safeParse(entry)
      const problem = result.success
        ? null
        : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
      return { status: item.status, entry: result.success ? result.data : entry, problem }
    })
    .sort((a, b) => Date.parse(b.entry.occurredAt) - Date.parse(a.entry.occurredAt))
}
