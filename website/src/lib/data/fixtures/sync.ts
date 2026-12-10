import type { TrailItem } from '../../trail/item'
import type { SyncContext } from '../../trail/sync/run'
import { blankSourceState, type SourceState } from '../../trail/sync/state'
import type { StoredRow } from '../../trail/sync/write'
import { fixtureBlueskyFetch } from './bluesky-feed'
import { fixtureStore } from './store'
import { fixtureYouTubeApi } from './youtube-api'

/*
 * The sync's stores over the fixture store, and the invented Bluesky account and YouTube channel
 * as its sources: with fixtures, "Sync now" runs the same sync the Lambda runs, and its items
 * arrive as pending.
 */

/** The sources' APIs, as the sync function reaches them. */
export const fixtureSourceFetch: typeof fetch = (input, init) =>
  new URL(input instanceof Request ? input.url : String(input)).host === 'www.googleapis.com'
    ? fixtureYouTubeApi(input, init)
    : fixtureBlueskyFetch(input, init)

const row = (item: TrailItem): StoredRow => ({
  item: structuredClone(item),
  payload: structuredClone(item.entry.payload),
  updatedAt: item.updatedAt,
})

export function fixtureSyncContext(): SyncContext {
  return {
    items: {
      async read(ids) {
        const rows = new Map<string, StoredRow>()
        for (const item of fixtureStore().trail)
          if (ids.includes(item.id)) rows.set(item.id, row(item))
        return rows
      },
      async create(item) {
        const store = fixtureStore()
        if (store.trail.some((stored) => stored.id === item.id)) return false
        store.trail.push(structuredClone(item))
        return true
      },
      async update(id, { payload, syncedAt }, seen) {
        const store = fixtureStore()
        const index = store.trail.findIndex((item) => item.id === id)
        const item = store.trail[index]
        if (!item || item.updatedAt !== seen) return false
        store.trail[index] = {
          ...item,
          entry: { ...item.entry, payload: structuredClone(payload) } as TrailItem['entry'],
          syncedAt,
          updatedAt: syncedAt,
        }
        return true
      },
    },
    states: {
      async read(source) {
        const state = fixtureStore().sources[source]
        return state ? structuredClone(state) : null
      },
      async record(source, run, seen) {
        const sources: Partial<Record<string, SourceState>> = fixtureStore().sources
        const state = sources[source] ?? blankSourceState(source)
        const placed = state.cursor === seen.cursor && state.configuredAt === seen.configuredAt
        const { cursor, backfilledTo, ...report } = run
        sources[source] = { ...state, ...report, ...(placed ? { cursor, backfilledTo } : {}) }
      },
    },
    fetch: fixtureSourceFetch,
    now: () => new Date(),
    log: () => {},
    limits: { pauseMs: 0 },
    secrets: { ...fixtureStore().secrets },
  }
}
