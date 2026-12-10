import { LOCALES, type Locale } from '../../types'
import { isPublicReady } from '../copies'
import type { StoredBlueskyPayload } from '../entry'
import { publicEntry, type TrailItem } from '../item'
import { externalEntrySchema } from '../schemas'
import { incomingEntry } from '../sources/adapter'
import { incomingThreadCount, syncedThreadMore, type BlueskyIncoming } from '../sources/bluesky'
import { mapBlueskyMedia, type MediaSlot } from '../sources/bluesky/media'

/*
 * What a sync writes for one incoming item, given what is stored for it. The sync may change what
 * Bluesky says (the payload, its counts) and when it said it; everything the owner decides
 * (status, size, trails, language, captions, copies, approval) stays as it is, whatever the
 * item's status. An item a visitor could see before a sync can still be seen after it.
 */

/** Counts of likes, reposts and replies are refreshed while the post is this young. */
export const COUNTS_REFRESH_DAYS = 30
const DAY = 86_400_000

/** A stored row as the sync reads it. */
export interface StoredRow {
  /** The item; null when the row exists but cannot be read as one. */
  item: TrailItem | null
  /** The stored payload as far as it parses. */
  payload: unknown
  /** What the row's `updatedAt` was when it was read: a write is made only if it still is. */
  updatedAt: string | null
}

export type WriteDecision =
  | { kind: 'create'; item: TrailItem }
  | {
      kind: 'update'
      payload: StoredBlueskyPayload
      /** Images kept from the stored payload because the new ones have no copy. */
      kept: number
      /** True when only counts changed, so that an approved item stays on its trails. */
      held: boolean
    }
  | { kind: 'unchanged' }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** Deep equality of JSON values, whatever the order of their keys. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, i) => sameJson(value, b[i]))
    )
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a).filter((key) => a[key] !== undefined)
  const other = Object.keys(b).filter((key) => b[key] !== undefined)
  return keys.length === other.length && keys.every((key) => sameJson(a[key], b[key]))
}

/** A new item: pending, with the adapter's size, the trails of its language, and no copies. */
export function newTrailItem(incoming: BlueskyIncoming, now: Date): TrailItem {
  const at = now.toISOString()
  const entry = incomingEntry('bluesky', incoming)
  return {
    id: entry.id,
    status: 'PENDING',
    locales: LOCALES.filter((locale) => incoming.locales.includes(locale)),
    entry,
    approvedAt: null,
    syncedAt: at,
    createdAt: at,
    updatedAt: at,
  }
}

const isCount = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0

function storedStats(value: unknown): StoredBlueskyPayload['stats'] | null {
  if (!isRecord(value)) return null
  const { replies, reposts, likes } = value
  return isCount(replies) && isCount(reposts) && isCount(likes) ? { replies, reposts, likes } : null
}

/** Where each image of a payload is, by its path in the payload. */
function slotsOf(payload: unknown): Map<string, MediaSlot> {
  const slots = new Map<string, MediaSlot>()
  mapBlueskyMedia(payload, (slot) => {
    slots.set(slot.path, slot)
    return 'keep'
  })
  return slots
}

/**
 * The incoming payload with what the sync keeps from the stored one: fields this run could not
 * read in full, a thread count that never goes down, counts of an older post as last seen, and,
 * where Bluesky now names an image with no copy (a changed avatar) and the stored payload names
 * one that has, the stored image.
 */
function mergedPayload(
  stored: unknown,
  incoming: BlueskyIncoming,
  copies: unknown,
  now: Date
): { payload: StoredBlueskyPayload; kept: number } {
  const before = isRecord(stored) ? stored : {}
  const next: Record<string, unknown> = { ...incoming.payload }
  for (const field of incoming.incomplete ?? []) {
    if (field !== 'threadMore' && Object.hasOwn(before, field)) next[field] = before[field]
  }
  const threadMore = before.threadMore
  next.threadMore = syncedThreadMore(
    Number.isInteger(threadMore) && Number(threadMore) >= 0 && Number(threadMore) <= 100
      ? Number(threadMore)
      : undefined,
    incomingThreadCount(incoming)
  )
  const young = now.getTime() - Date.parse(incoming.occurredAt) < COUNTS_REFRESH_DAYS * DAY
  const stats = storedStats(before.stats)
  if (!young && stats) next.stats = stats

  const storedSlots = slotsOf(stored)
  let kept = 0
  const payload = mapBlueskyMedia(next, (slot) => {
    if (isPublicReady(slot, copies)) return 'keep'
    const old = storedSlots.get(slot.path)
    if (!old || typeof old.src !== 'string' || old.src === slot.src) return 'keep'
    if (!isPublicReady(old, copies)) return 'keep'
    kept++
    return { src: old.src, ...old.size }
  }) as StoredBlueskyPayload
  return { payload, kept }
}

/** The trails a visitor sees the item on, as the public reader would serve it. */
function publicLocales(item: TrailItem): Locale[] {
  return item.locales.filter((locale) => {
    const entry = publicEntry(item, locale)
    return !!entry && externalEntrySchema.safeParse(entry).success
  })
}

const withPayload = (item: TrailItem, payload: unknown): TrailItem =>
  ({ ...item, entry: { ...item.entry, payload } }) as TrailItem

/**
 * What to write for an incoming item: a new pending item when none is stored, the payload when
 * what Bluesky says changed, or nothing.
 */
export function decideWrite(
  stored: StoredRow | null,
  incoming: BlueskyIncoming,
  now: Date
): WriteDecision {
  if (!stored) return { kind: 'create', item: newTrailItem(incoming, now) }
  const { item } = stored
  let { payload, kept } = mergedPayload(stored.payload, incoming, item?.copies, now)
  let held = false

  const visible = item ? publicLocales(item) : []
  if (item && visible.length > 0) {
    const stillVisible = publicLocales(withPayload(item, payload))
    if (!visible.every((locale) => stillVisible.includes(locale))) {
      // Bluesky names an image the site has no copy of where there was none (a new avatar, a
      // quote that came back): keep what the visitor sees and take only the counts.
      const counts = { stats: payload.stats, threadMore: payload.threadMore }
      payload = { ...(stored.payload as StoredBlueskyPayload), ...counts }
      kept = 0
      held = true
    }
  }

  if (sameJson(payload, stored.payload)) return { kind: 'unchanged' }
  return { kind: 'update', payload, kept, held }
}
