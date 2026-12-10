import type { z } from 'zod'
import type { Locale } from '../../types'
import type { RemoteMedia } from '../copies'
import type { CardSize, ExternalSource, StoredEntry } from '../entry'

/*
 * What every source adapter offers. Pure TypeScript, shared by the app and the sync Lambda: no
 * Next or browser imports, and the network only through the `fetch` it is given.
 */

/** An item as its source gives it, ready to be stored as a pending item. */
export interface Incoming<Payload> {
  /** The item's id at its source; stored as `${source}:${externalId}`. */
  externalId: string
  /** ISO time in UTC it happened at the source. */
  occurredAt: string
  /** The original, where a click on the card goes. */
  url: string
  /** The language of its text, when the source says and the site has it. */
  lang?: string
  /** The trails it goes to once approved. */
  locales: Locale[]
  /** The card's default size. */
  size: CardSize
  payload: Payload
  /**
   * Payload fields this run could not read in full; their values are placeholders, and a sync
   * keeps what it has stored for them. Absent when everything was read.
   */
  incomplete?: (keyof Payload & string)[]
}

export type PullErrorKind =
  | 'actor-not-found'
  | 'channel-not-found'
  | 'bad-key'
  | 'quota'
  | 'bad-request'
  | 'bad-cursor'
  | 'rate-limited'
  | 'server'
  | 'timeout'
  | 'network'
  | 'bad-answer'

export interface PullError {
  kind: PullErrorKind
  /** The HTTP status, when there was an answer. */
  status: number | null
  /** For the owner, in the sources page. */
  message: string
}

export interface PullLimits {
  /** Requests per run; a run that stops at this limit returns a cursor to continue from. */
  pages: number
  /** Per request, in milliseconds. */
  timeoutMs: number
  /** Pause between two requests, in milliseconds. */
  pauseMs: number
}

export interface PullContext<Config> {
  config: Config
  /** Where an earlier run stopped, to continue with older items; null starts at the newest. */
  cursor: string | null
  fetch: typeof fetch
  /**
   * What the source needs to be asked at all (YouTube: the API key), from the environment of the
   * run. Never part of the configuration, an item, an error or a log.
   */
  secret?: string
  limits?: Partial<PullLimits>
}

export interface PullResult<Payload, Skip extends string = string, Note extends string = string> {
  items: Incoming<Payload>[]
  /** What was left out, counted by reason. */
  skipped: Partial<Record<Skip, number>>
  /** Items that could not be read, with the reason; each was skipped, nothing else was. */
  unreadable: { uri: string | null; reason: string }[]
  /** Parts of items that were left out, counted by reason (the items themselves came in). */
  notes: Partial<Record<Note, number>>
  /** Where a later run continues; null when this one reached the cut-off or the end. */
  cursor: string | null
  /** Pages read. */
  pages: number
  /** Why the run stopped early; what it read before that is in `items`. */
  error: PullError | null
}

export interface SourceAdapter<Config, Payload> {
  source: ExternalSource
  intake: 'pull' | 'pick' | 'import'
  config: z.ZodType<Config>
  /** The payload as stored: checked on write and again on read. */
  payload: z.ZodType<Payload>
  pull?(context: PullContext<Config>): Promise<PullResult<Payload>>
  /**
   * Every remote image an item needs on the site before it can be public, once each; null when
   * one of its image sources is of a shape the site does not copy from, which makes the item
   * unusable (nothing of it may be fetched).
   */
  media(payload: unknown): RemoteMedia[] | null
}

/** The stored entry for an incoming item. */
export function incomingEntry<P>(source: ExternalSource, incoming: Incoming<P>): StoredEntry {
  const { externalId, occurredAt, url, lang, size, payload } = incoming
  return {
    source,
    id: `${source}:${externalId}`,
    occurredAt,
    href: url,
    ...(lang ? { lang } : {}),
    size,
    payload,
  } as StoredEntry
}
