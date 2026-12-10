import { z } from 'zod'
import { LOCALES } from '../../types'
import type { ExternalSource } from '../entry'
import type { BlueskyConfig } from '../sources/bluesky'
import { DID_PATTERN } from '../sources/bluesky/urls'
import type { YouTubeConfig } from '../sources/youtube/videos'
import { CHANNEL_ID_PATTERN } from '../sources/youtube/urls'

/*
 * Where each source that the sync pulls from stands: one row per source, read and written by the
 * admin (the settings) and by the sync (where it is in the feed, what its last run did). The
 * account lives here and nowhere in the repository, so a fork never syncs someone else's.
 */

/** The sources the sync pulls from on its own. */
export const PULL_SOURCES = ['bluesky', 'youtube'] as const satisfies readonly ExternalSource[]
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

/** The YouTube channel and what comes in from it, as the owner saved them. */
export const youtubeSettingsSchema = z.object({
  /** The channel, by id: what the sync reads. */
  channelId: z.string().regex(CHANNEL_ID_PATTERN),
  /** The handle and the name the channel had when it was looked up, to recognise it by. */
  handle: z.string().trim().min(1).max(200),
  name: z.string().max(200),
  /** Videos published before this time stay out; null brings in every upload. */
  cutoff: z.iso.datetime({ offset: true }).nullable(),
  /** The trail of a video that names no language the site has. */
  defaultLang: z.enum(LOCALES),
})
export type YouTubeSettings = z.infer<typeof youtubeSettingsSchema>

export const youtubeConfig = ({
  channelId,
  cutoff,
  defaultLang,
}: YouTubeSettings): YouTubeConfig => ({ channelId, cutoff, defaultLang })

export interface SourceSettings {
  bluesky: BlueskySettings
  youtube: YouTubeSettings
}

export const SETTINGS_SCHEMAS: { [S in PullSource]: z.ZodType<SourceSettings[S]> } = {
  bluesky: blueskySettingsSchema,
  youtube: youtubeSettingsSchema,
}

/** The account a source's settings name: what tells one account from another. */
const accountOf = (settings: SourceSettings[PullSource] | null | undefined) =>
  !settings ? null : 'did' in settings ? settings.did : settings.channelId

/** What one run did, for the sources page. Counts and reasons only, never a post's text. */
export interface SyncResult {
  trigger: 'schedule' | 'manual'
  ranAt: string
  /** Stored as pending. */
  new: number
  /** What the source says changed (text, images, counts) and was written. */
  updated: number
  /** Read and found as stored: nothing written. */
  unchanged: number
  /** Could not be written; the next run tries them again. */
  failed: number
  /** What the source gave that is not an item, by reason (see each adapter's skips). */
  skipped: Partial<Record<string, number>>
  /** Items that could not be read, and the first few of them. */
  unreadable: number
  unreadablePosts: { uri: string | null; reason: string }[]
  /** Parts of items that were left out, by reason. */
  notes: Partial<Record<string, number>>
  /** Images whose copy was kept because the source now names one that has none yet. */
  keptImages: number
  /** Approved items whose new content would have taken them off a trail: only counts changed. */
  held: number
  pages: number
  /** False when a later run continues with older posts. */
  caughtUp: boolean
  /** YouTube: the units of the API key's daily quota the run used. */
  quota?: number
}

/** A source's row, as the admin and the sync read it. */
export interface SourceState<S extends PullSource = PullSource> {
  source: S
  enabled: boolean
  /** Null until the account is connected, or when the stored settings cannot be read. */
  settings: SourceSettings[S] | null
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

export function blankSourceState<S extends PullSource>(source: S): SourceState<S> {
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
export interface SettingsWrite<S extends PullSource = PullSource> {
  enabled: boolean
  settings: SourceSettings[S]
  configuredAt: string
  /** Present when the place in the feed starts over: another account was connected. */
  cursor?: null
  backfilledTo?: null
}

/**
 * What saving the settings writes. Another account starts over at its newest post; a cut-off
 * moved back is noticed by the next run, which then reads down to it.
 */
export function settingsWrite<S extends PullSource>(
  existing: Pick<SourceState, 'settings'> | null,
  input: { enabled: boolean; settings: SourceSettings[S] },
  now: Date
): SettingsWrite<S> {
  const sameAccount = accountOf(existing?.settings) === accountOf(input.settings)
  return {
    enabled: input.enabled,
    settings: input.settings,
    configuredAt: now.toISOString(),
    ...(sameAccount ? {} : { cursor: null, backfilledTo: null }),
  }
}
