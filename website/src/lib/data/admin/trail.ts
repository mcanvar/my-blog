import 'server-only'
import { requireAdmin } from '../../auth/admin'
import type { ExternalEntry } from '../../trail/entry'
import { externalEntrySchema } from '../../trail/schemas'
import type { Locale } from '../../types'
import type { TrailItemStatus } from '../fixtures/trail'
import { getDataSource } from '../source'

export interface TrailItemPreview {
  status: TrailItemStatus
  entry: ExternalEntry
  /** Why the schema rejects it (the trail would drop it); null when it passes. */
  problem: string | null
}

/**
 * Every external item meant for the trail in `locale`, in any status, newest first: what the card
 * gallery (and later the approval inbox) shows. Empty until the backend for them exists.
 */
export async function listTrailItems(locale: Locale): Promise<TrailItemPreview[]> {
  await requireAdmin()
  if (getDataSource() !== 'fixtures') return []
  const [{ fixtureStore }, { trailItemsFor }] = await Promise.all([
    import('../fixtures/store'),
    import('../fixtures/trail'),
  ])
  return trailItemsFor(fixtureStore().trail, locale)
    .map(({ status, entry }) => {
      const result = externalEntrySchema.safeParse(entry)
      const problem = result.success
        ? null
        : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
      return { status, entry: result.success ? result.data : entry, problem }
    })
    .sort((a, b) => Date.parse(b.entry.occurredAt) - Date.parse(a.entry.occurredAt))
}
