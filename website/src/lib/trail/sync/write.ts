import { LOCALES, type Locale } from '../../types'
import { isPublicReady, isYouTubePublicReady } from '../copies'
import { YOUTUBE_KINDS, type StoredBlueskyPayload, type StoredYouTubePayload } from '../entry'
import { publicEntry, type TrailItem } from '../item'
import { externalEntrySchema } from '../schemas'
import { incomingEntry, type Incoming } from '../sources/adapter'
import { incomingThreadCount, syncedThreadMore, type BlueskyIncoming } from '../sources/bluesky'
import { mapBlueskyMedia, type MediaSlot } from '../sources/bluesky/media'
import { withKind } from '../sources/youtube/kind'
import { mapYouTubeMedia, type YouTubeSlot } from '../sources/youtube/media'
import type { YouTubeIncoming } from '../sources/youtube/videos'
import type { PullSource } from './state'

/*
 * What a sync writes for one incoming item, given what is stored for it. The sync may change what
 * the source says (the payload, its counts) and when it said it; everything the owner decides
 * (status, size, trails, language, captions, copies, approval, and whether a YouTube item is a
 * Short or a video) stays as it is, whatever the item's status. An item a visitor could see before
 * a sync can still be seen after it.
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

export type WriteDecision<Payload = StoredBlueskyPayload> =
  | { kind: 'create'; item: TrailItem }
  | {
      kind: 'update'
      payload: Payload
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
export function newTrailItem<Payload>(
  incoming: Incoming<Payload>,
  now: Date,
  source: PullSource = 'bluesky'
): TrailItem {
  const at = now.toISOString()
  const entry = incomingEntry(source, incoming)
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

const isYoung = (occurredAt: string, now: Date) =>
  now.getTime() - Date.parse(occurredAt) < COUNTS_REFRESH_DAYS * DAY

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
  const stats = storedStats(before.stats)
  if (!isYoung(incoming.occurredAt, now) && stats) next.stats = stats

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

function storedYouTubeStats(value: unknown): StoredYouTubePayload['stats'] | null {
  if (!isRecord(value)) return null
  const { views, likes } = value
  return isCount(views) && isCount(likes) ? { views, likes } : null
}

/**
 * The incoming YouTube payload with what the sync keeps from the stored one: Short or video as
 * stored (the owner's correction, or what the first run said) with the frame that goes with it,
 * fields this run could not read in full, counts of an older video as last seen, and, where
 * YouTube now names an image with no copy (a changed avatar) and the stored payload names one
 * that has, the stored image.
 */
function mergedYouTubePayload(
  stored: unknown,
  incoming: YouTubeIncoming,
  copies: unknown,
  now: Date
): { payload: StoredYouTubePayload; kept: number } {
  const before = isRecord(stored) ? stored : {}
  const next: Record<string, unknown> = { ...incoming.payload }
  for (const field of incoming.incomplete ?? []) {
    if (field !== 'kind' && Object.hasOwn(before, field)) next[field] = before[field]
  }
  const kind = YOUTUBE_KINDS.find((value) => value === before.kind)
  if (kind && kind !== incoming.payload.kind) {
    next.kind = kind
    next.frame = Object.hasOwn(before, 'frame')
      ? before.frame
      : withKind(incoming.payload, kind).frame
  }
  const stats = storedYouTubeStats(before.stats)
  if (!isYoung(incoming.occurredAt, now) && stats) next.stats = stats

  const videoId = next.videoId
  const storedSlots = new Map<string, YouTubeSlot>()
  mapYouTubeMedia(stored, (slot) => {
    storedSlots.set(slot.path, slot)
    return 'keep'
  })
  let kept = 0
  const payload = mapYouTubeMedia(next, (slot) => {
    if (isYouTubePublicReady(slot, videoId, copies)) return 'keep'
    const old = storedSlots.get(slot.path)
    if (!old || typeof old.src !== 'string' || old.src === slot.src) return 'keep'
    if (!isYouTubePublicReady(old, videoId, copies)) return 'keep'
    kept++
    return { src: old.src, ...old.size }
  }) as StoredYouTubePayload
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
 * What to write: a new pending item when none is stored, the merged payload when it differs from
 * what is stored, or nothing. When the merged payload would take an approved item off a trail
 * (the source names an image the site has no copy of where there was none: a new avatar, a quote
 * that came back), the visitor keeps what he sees and the item takes only the counts.
 */
function decide<Payload>(
  stored: StoredRow | null,
  incoming: Incoming<Payload>,
  now: Date,
  source: PullSource,
  merge: (stored: unknown, copies: unknown) => { payload: Payload; kept: number },
  counts: (payload: Payload) => Partial<Payload>
): WriteDecision<Payload> {
  if (!stored) return { kind: 'create', item: newTrailItem(incoming, now, source) }
  const { item } = stored
  let { payload, kept } = merge(stored.payload, item?.copies)
  let held = false

  const visible = item ? publicLocales(item) : []
  if (item && visible.length > 0) {
    const stillVisible = publicLocales(withPayload(item, payload))
    if (!visible.every((locale) => stillVisible.includes(locale))) {
      payload = { ...(stored.payload as Payload), ...counts(payload) }
      kept = 0
      held = true
    }
  }

  if (sameJson(payload, stored.payload)) return { kind: 'unchanged' }
  return { kind: 'update', payload, kept, held }
}

/**
 * What to write for an incoming Bluesky item: a new pending item when none is stored, the payload
 * when what Bluesky says changed, or nothing.
 */
export function decideWrite(
  stored: StoredRow | null,
  incoming: BlueskyIncoming,
  now: Date
): WriteDecision {
  return decide(
    stored,
    incoming,
    now,
    'bluesky',
    (payload, copies) => mergedPayload(payload, incoming, copies, now),
    ({ stats, threadMore }) => ({ stats, threadMore })
  )
}

/**
 * What to write for an incoming YouTube item: a new pending item when none is stored, the payload
 * when what YouTube says changed, or nothing. Short or video, once stored, is never changed.
 */
export function decideYouTubeWrite(
  stored: StoredRow | null,
  incoming: YouTubeIncoming,
  now: Date
): WriteDecision<StoredYouTubePayload> {
  return decide(
    stored,
    incoming,
    now,
    'youtube',
    (payload, copies) => mergedYouTubePayload(payload, incoming, copies, now),
    ({ stats }) => ({ stats })
  )
}
