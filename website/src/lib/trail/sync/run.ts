import type { TrailItem } from '../item'
import type { PullLimits } from '../sources/adapter'
import {
  pullBluesky,
  type BlueskyIncoming,
  type BlueskyNote,
  type BlueskyPull,
  type BlueskySkip,
} from '../sources/bluesky'
import { blueskyConfig, type PullSource, type SourceState, type SyncResult } from './state'
import { decideWrite, type StoredRow } from './write'

/*
 * One run of the sync for one source: read the feed, write what changed, record where it got to.
 * The run is safe to repeat and safe to overlap with another: an item is written only if it is
 * still as the run read it, and the place in the feed only moves if no other run moved it.
 */

/** The items of one source as the sync reads and writes them. */
export interface SyncStore {
  /** The rows stored under these ids; an id without a row is absent from the map. */
  read(ids: string[]): Promise<Map<string, StoredRow>>
  /** Stores a new item; false when one with its id exists already. */
  create(item: TrailItem): Promise<boolean>
  /** Writes the payload; false when the row is gone or changed since `seen` was read. */
  update(
    id: string,
    change: { payload: unknown; syncedAt: string },
    seen: string | null
  ): Promise<boolean>
}

export interface RunRecord {
  lastRunAt: string
  lastResult: SyncResult
  lastError: string | null
  cursor: string | null
  backfilledTo: string | null
}

export interface StateStore {
  read(source: PullSource): Promise<SourceState | null>
  /**
   * Records a run. The place in the feed (`cursor`, `backfilledTo`) is written only if neither it
   * nor the settings changed since the run read them; the rest always is.
   */
  record(
    source: PullSource,
    run: RunRecord,
    seen: Pick<SourceState, 'cursor' | 'configuredAt'>
  ): Promise<void>
}

/** One JSON line per event: ids, counts and reasons, never a post's text. */
export type SyncLog = (entry: { outcome: string } & Record<string, unknown>) => void

export interface SyncContext {
  items: SyncStore
  states: StateStore
  fetch: typeof fetch
  now: () => Date
  log: SyncLog
  limits?: Partial<PullLimits>
}

export type SyncTrigger = SyncResult['trigger']

export interface SyncOutcome {
  source: PullSource
  /** False when the source is not connected or is off: nothing was read or written. */
  ran: boolean
  result: SyncResult | null
  error: string | null
}

/**
 * Three pages of a hundred feed items hold the owner's posts since the cut-off (about 190). Each
 * request may take six seconds and they come one after another, so a run reads for at most
 * about 20 seconds: inside the 30 seconds AppSync gives "Sync now", with room for the writes.
 */
export const SYNC_LIMITS: PullLimits = { pages: 3, timeoutMs: 6_000, pauseMs: 300 }
const BATCH = 100
const PARALLEL_WRITES = 8
const ATTEMPTS = 3
const SAMPLES = 10

const NOT_CONNECTED = 'Bluesky is not connected. Look up the account and save it first.'
const OFF = 'Syncing is off for this source. Turn it on to sync.'
const STORAGE =
  'The site’s database did not answer while saving posts. The next run tries them again.'

/** True when a read down to `backfilledTo` covers everything down to `cutoff`. */
export function covers(backfilledTo: string | null, cutoff: string | null): boolean {
  if (backfilledTo === 'all') return true
  if (!backfilledTo || cutoff === null) return false
  return Date.parse(backfilledTo) <= Date.parse(cutoff)
}

/** The older of two read-down-to marks. */
function older(a: string | null, b: string): string {
  if (!a || b === 'all') return b
  if (a === 'all') return a
  return Date.parse(a) <= Date.parse(b) ? a : b
}

type Place = Pick<SourceState, 'cursor' | 'backfilledTo'>

/**
 * Reads the feed. A run starts at the newest post and reads down to the cut-off within its page
 * limit. When it cannot get there (the cut-off moved back), it keeps the cursor, and each later
 * run reads the newest page and continues from the cursor with the pages left, until it reaches
 * the cut-off. After that, runs read only the newest posts again: a run that stops at its page
 * limit then leaves no cursor, so the feed is never read down again and again.
 */
async function readFeed(
  state: SourceState,
  pull: (cursor: string | null, pages: number) => Promise<BlueskyPull>,
  cutoff: string | null,
  pages: number
): Promise<{ pulls: BlueskyPull[]; place: Place }> {
  const reached = older(state.backfilledTo, cutoff ?? 'all')
  const { cursor, backfilledTo } = state
  if (cursor === null) {
    const head = await pull(null, pages)
    const done = head.cursor === null && !head.error
    const place: Place = done
      ? { cursor: null, backfilledTo: reached }
      : covers(backfilledTo, cutoff)
        ? { cursor: null, backfilledTo }
        : { cursor: head.cursor, backfilledTo }
    return { pulls: [head], place }
  }
  const head = pages > 1 ? [await pull(null, 1)] : []
  const rest = await pull(cursor, Math.max(1, pages - 1))
  const done = rest.cursor === null && !rest.error
  return {
    pulls: [...head, rest],
    // After a cursor Bluesky could not continue from, the next run starts at the newest post.
    place: done ? { cursor: null, backfilledTo: reached } : { cursor: rest.cursor, backfilledTo },
  }
}

function add<K extends string>(into: Partial<Record<K, number>>, from: Partial<Record<K, number>>) {
  for (const [key, n] of Object.entries(from) as [K, number][]) into[key] = (into[key] ?? 0) + n
}

/** Runs `work` over `list`, at most `limit` at a time. */
async function inParallel<T>(list: T[], limit: number, work: (value: T) => Promise<void>) {
  let next = 0
  const worker = async () => {
    while (next < list.length) await work(list[next++]!)
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker))
}

type Written = 'new' | 'updated' | 'unchanged' | 'failed'

/** Syncs one source now: every step is recorded, and nothing here throws on a post or a page. */
export async function syncSource(
  source: PullSource,
  trigger: SyncTrigger,
  context: SyncContext
): Promise<SyncOutcome> {
  const { items: store, states, log } = context
  const notRun = (error: string): SyncOutcome => ({ source, ran: false, result: null, error })

  const state = await states.read(source)
  if (!state?.settings) {
    log({ outcome: 'source_not_connected', from: source, trigger })
    return notRun(NOT_CONNECTED)
  }
  if (!state.enabled) {
    log({ outcome: 'source_off', from: source, trigger })
    return notRun(OFF)
  }

  const now = context.now()
  const ranAt = now.toISOString()
  const config = blueskyConfig(state.settings)
  const limits = { ...SYNC_LIMITS, ...context.limits }
  const pull = (cursor: string | null, pages: number) =>
    pullBluesky({ config, cursor, fetch: context.fetch, limits: { ...limits, pages } })
  const { pulls, place } = await readFeed(state, pull, config.cutoff, limits.pages)

  const result: SyncResult = {
    trigger,
    ranAt,
    new: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
    skipped: {},
    unreadable: 0,
    unreadablePosts: [],
    notes: {},
    keptImages: 0,
    held: 0,
    pages: 0,
    caughtUp: false,
  }
  const incoming = new Map<string, BlueskyIncoming>()
  for (const read of pulls) {
    // The newest page comes first: its thread counts are complete.
    for (const item of read.items) {
      const id = `${source}:${item.externalId}`
      if (!incoming.has(id)) incoming.set(id, item)
    }
    add<BlueskySkip>(result.skipped, read.skipped)
    add<BlueskyNote>(result.notes, read.notes)
    result.unreadable += read.unreadable.length
    result.pages += read.pages
    for (const post of read.unreadable) {
      if (result.unreadablePosts.length < SAMPLES) result.unreadablePosts.push(post)
      log({ outcome: 'post_unreadable', from: source, uri: post.uri, reason: post.reason })
    }
  }
  const pullError = pulls.find((read) => read.error)?.error ?? null
  let storageFailed = false

  const write = async (
    id: string,
    item: BlueskyIncoming,
    row: StoredRow | null
  ): Promise<Written> => {
    let stored = row
    for (let attempt = 1; ; attempt++) {
      const decision = decideWrite(stored, item, now)
      if (decision.kind === 'unchanged') return 'unchanged'
      const written =
        decision.kind === 'create'
          ? await store.create(decision.item)
          : await store.update(
              id,
              { payload: decision.payload, syncedAt: ranAt },
              stored!.updatedAt
            )
      if (written) {
        if (decision.kind === 'create') return 'new'
        result.keptImages += decision.kept
        if (decision.held) result.held += 1
        return 'updated'
      }
      // Another run, or the owner, changed it since it was read: decide again on what is there now.
      if (attempt >= ATTEMPTS) {
        log({ outcome: 'item_conflict', from: source, id })
        return 'failed'
      }
      stored = (await store.read([id])).get(id) ?? null
    }
  }

  const list = [...incoming]
  for (let start = 0; start < list.length; start += BATCH) {
    const batch = list.slice(start, start + BATCH)
    let rows: Map<string, StoredRow>
    try {
      rows = await store.read(batch.map(([id]) => id))
    } catch (error) {
      storageFailed = true
      result.failed += batch.length
      log({ outcome: 'storage_read_failed', from: source, error: errorName(error) })
      continue
    }
    await inParallel(batch, PARALLEL_WRITES, async ([id, item]) => {
      try {
        result[await write(id, item, rows.get(id) ?? null)] += 1
      } catch (error) {
        storageFailed = true
        result.failed += 1
        log({ outcome: 'item_write_failed', from: source, id, error: errorName(error) })
      }
    })
  }

  // A run that could not write everything it read keeps its place, so the next one reads it again.
  const kept =
    result.failed > 0 ? { cursor: state.cursor, backfilledTo: state.backfilledTo } : place
  result.caughtUp = kept.cursor === null && covers(kept.backfilledTo, config.cutoff)
  const lastError = pullError?.message ?? (storageFailed ? STORAGE : null)
  try {
    await states.record(
      source,
      { lastRunAt: ranAt, lastResult: result, lastError, ...kept },
      { cursor: state.cursor, configuredAt: state.configuredAt }
    )
  } catch (error) {
    log({ outcome: 'state_write_failed', from: source, error: errorName(error) })
  }

  const { unreadablePosts: _samples, ...counts } = result
  log({ outcome: 'sync_done', from: source, ...counts })
  if (lastError) {
    log({
      outcome: 'sync_error',
      from: source,
      kind: pullError?.kind ?? 'storage',
      status: pullError?.status ?? null,
    })
  }
  return { source, ran: true, result, error: lastError }
}

const errorName = (error: unknown) => (error instanceof Error ? error.name : 'unknown')
