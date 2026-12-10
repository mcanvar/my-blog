import { z } from 'zod'
import { LOCALES } from '../../types'
import type { ExternalSource } from '../entry'
import type { BlueskyConfig, BlueskyNote, BlueskySkip } from '../sources/bluesky'
import { DID_PATTERN } from '../sources/bluesky/urls'

/*
 * Where each source that the sync pulls from stands: one row per source, read and written by the
 * admin (the settings) and by the sync (where it is in the feed, what its last run did). The
 * account lives here and nowhere in the repository, so a fork never syncs someone else's.
 */

/** The sources the sync pulls from on its own. */
export const PULL_SOURCES = ['bluesky'] as const satisfies readonly ExternalSource[]
export type PullSource = (typeof PULL_SOURCES)[number]

export const isPullSource = (value: unknown): value is PullSource =>
  PULL_SOURCES.includes(value as PullSource)

/** A handle as Bluesky shows it: a domain name, without the @. */
export const HANDLE_PATTERN =
  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** The Bluesky account and what comes in from it, as the owner saved them. */
export const blueskySettingsSchema = z.object({
  /** The account, by DID: what the sync reads. */
  did: z.string().regex(DID_PATTERN),
  /** The handle and the name the account had when it was looked up, to recognise it by. */
  handle: z.string().regex(HANDLE_PATTERN),
  name: z.string().max(200),
  /** Posts written before this time stay out; null brings in everything the feed has. */
  cutoff: z.iso.datetime({ offset: true }).nullable(),
  /** The trail of a post that names no language the site has. */
  defaultLang: z.enum(LOCALES),
})
export type BlueskySettings = z.infer<typeof blueskySettingsSchema>

export const blueskyConfig = ({ did, cutoff, defaultLang }: BlueskySettings): BlueskyConfig => ({
  did,
  cutoff,
  defaultLang,
})

/** What one run did, for the sources page. Counts and reasons only, never a post's text. */
export interface SyncResult {
  trigger: 'schedule' | 'manual'
  ranAt: string
  /** Stored as pending. */
  new: number
  /** What Bluesky says changed (text, images, counts) and was written. */
  updated: number
  /** Read and found as stored: nothing written. */
  unchanged: number
  /** Could not be written; the next run tries them again. */
  failed: number
  /** Feed items that are not items, by reason. */
  skipped: Partial<Record<BlueskySkip, number>>
  /** Posts that could not be read, and the first few of them. */
  unreadable: number
  unreadablePosts: { uri: string | null; reason: string }[]
  /** Parts of items that were left out, by reason. */
  notes: Partial<Record<BlueskyNote, number>>
  /** Images whose copy was kept because Bluesky now names one that has none yet. */
  keptImages: number
  /** Approved items whose new content would have taken them off a trail: only counts changed. */
  held: number
  pages: number
  /** False when a later run continues with older posts. */
  caughtUp: boolean
}

/** A source's row, as the admin and the sync read it. */
export interface SourceState {
  source: PullSource
  enabled: boolean
  /** Null until the account is connected, or when the stored settings cannot be read. */
  settings: BlueskySettings | null
  /** When the owner last saved the settings. */
  configuredAt: string | null
  /** Where the next run continues with older posts; null when it starts at the newest. */
  cursor: string | null
  /**
   * The oldest cut-off down to which a run has read the whole feed (`all` for none): later runs
   * only read the newest posts unless the cut-off moves back further.
   */
  backfilledTo: string | null
  lastRunAt: string | null
  lastResult: SyncResult | null
  /** Why the last run failed or stopped early, in words the owner can act on. */
  lastError: string | null
}

export function blankSourceState(source: PullSource): SourceState {
  return {
    source,
    enabled: false,
    settings: null,
    configuredAt: null,
    cursor: null,
    backfilledTo: null,
    lastRunAt: null,
    lastResult: null,
    lastError: null,
  }
}

/** The fields a save of the settings writes. */
export interface SettingsWrite {
  enabled: boolean
  settings: BlueskySettings
  configuredAt: string
  /** Present when the place in the feed starts over: another account was connected. */
  cursor?: null
  backfilledTo?: null
}

/**
 * What saving the settings writes. Another account starts over at its newest post; a cut-off
 * moved back is noticed by the next run, which then reads down to it.
 */
export function settingsWrite(
  existing: Pick<SourceState, 'settings'> | null,
  input: { enabled: boolean; settings: BlueskySettings },
  now: Date
): SettingsWrite {
  const sameAccount = existing?.settings?.did === input.settings.did
  return {
    enabled: input.enabled,
    settings: input.settings,
    configuredAt: now.toISOString(),
    ...(sameAccount ? {} : { cursor: null, backfilledTo: null }),
  }
}
