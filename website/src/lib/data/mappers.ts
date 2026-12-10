import { defaultSettings } from '../site'
import { readCopies } from '../trail/copies'
import {
  CARD_SIZES,
  EXTERNAL_SOURCES,
  type CardSize,
  type ExternalEntry,
  type StoredEntry,
} from '../trail/entry'
import {
  captionsFor,
  TRAIL_ITEM_STATUSES,
  type PhotoCaptions,
  type TrailItem,
  type TrailItemStatus,
} from '../trail/item'
import type { ChannelLookup } from '../trail/sources/youtube/channel'
import type { SyncOutcome } from '../trail/sync/run'
import {
  isPullSource,
  SETTINGS_SCHEMAS,
  type PullSource,
  type SourceState,
  type SyncResult,
} from '../trail/sync/state'
import {
  COMMENT_STATUSES,
  LOCALES,
  POST_STATUSES,
  type AdminComment,
  type AdminPost,
  type CommentStatus,
  type FaqItem,
  type Locale,
  type Post,
  type PostCover,
  type PostStatus,
  type PostSummary,
  type PublicComment,
  type SiteSettings,
  type SourceLink,
} from '../types'

type Maybe<T> = T | null | undefined
type Loose = Record<string, unknown>

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const nstr = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
const num = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : []
const isRecord = (v: unknown): v is Loose => !!v && typeof v === 'object' && !Array.isArray(v)
const oneOf = <T extends string>(options: readonly T[], v: unknown): v is T =>
  (options as readonly unknown[]).includes(v)

/**
 * A JSON field, whichever way it arrives: a map (written by AppSync, read from the table), JSON
 * text (AWSJSON in an API response, or written as a string), or JSON text encoded twice.
 */
export function readJson(v: unknown): unknown {
  let value = v
  for (let i = 0; i < 2 && typeof value === 'string'; i++) {
    try {
      value = JSON.parse(value)
    } catch {
      return undefined
    }
  }
  return value
}

export function toLocale(v: unknown): Locale {
  return (LOCALES as readonly string[]).includes(v as string) ? (v as Locale) : 'tr'
}

function toStatus(v: unknown): PostStatus {
  return (POST_STATUSES as readonly string[]).includes(v as string) ? (v as PostStatus) : 'DRAFT'
}

function toCommentStatus(v: unknown): CommentStatus {
  return (COMMENT_STATUSES as readonly string[]).includes(v as string)
    ? (v as CommentStatus)
    : 'PENDING'
}

function toCover(v: unknown): PostCover | null {
  if (!v || typeof v !== 'object') return null
  const c = v as Loose
  if (typeof c.key !== 'string' || !c.key) return null
  return {
    key: c.key,
    alt: str(c.alt),
    width: typeof c.width === 'number' ? c.width : null,
    height: typeof c.height === 'number' ? c.height : null,
  }
}

function toFaq(v: unknown): FaqItem[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((x): x is Loose => !!x && typeof x === 'object')
    .map((x) => ({ q: str(x.q), a: str(x.a) }))
    .filter((x) => x.q && x.a)
}

function toSources(v: unknown): SourceLink[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((x): x is Loose => !!x && typeof x === 'object')
    .map((x) => ({ title: str(x.title), url: str(x.url) }))
    .filter((x) => x.title && x.url)
}

export function toSummary(raw: Maybe<Loose>): PostSummary | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.slug !== 'string') return null
  return {
    id: raw.id,
    translationKey: str(raw.translationKey, raw.id),
    locale: toLocale(raw.locale),
    slug: raw.slug,
    title: str(raw.title),
    description: str(raw.description),
    tags: strings(raw.tags),
    cover: toCover(raw.cover),
    publishedAt: str(raw.publishedAt, str(raw.createdAt)),
    updatedAt: str(raw.updatedAt, str(raw.publishedAt)),
    readingMinutes: Math.max(1, num(raw.readingMinutes, 1)),
  }
}

export function toPost(raw: Maybe<Loose>): Post | null {
  const summary = toSummary(raw)
  if (!summary || !raw) return null
  return {
    ...summary,
    seoTitle: nstr(raw.seoTitle),
    tldr: strings(raw.tldr),
    keyTakeaways: strings(raw.keyTakeaways),
    content: str(raw.content),
    faq: toFaq(raw.faq),
    sources: toSources(raw.sources),
    wordCount: num(raw.wordCount),
    noindex: bool(raw.noindex, false),
    canonicalUrl: nstr(raw.canonicalUrl),
    commentsEnabled: bool(raw.commentsEnabled, true),
    createdAt: str(raw.createdAt, summary.publishedAt),
  }
}

export function toAdminPost(raw: Maybe<Loose>): AdminPost | null {
  const post = toPost(raw)
  if (!post || !raw) return null
  return {
    ...post,
    status: toStatus(raw.status),
    needsReview: bool(raw.needsReview, false),
    publishedAt: nstr(raw.publishedAt),
    legacyHtml: nstr(raw.legacyHtml),
  }
}

export function toPublicComment(raw: Maybe<Loose>): PublicComment | null {
  if (!raw || typeof raw.id !== 'string') return null
  return {
    id: raw.id,
    postId: str(raw.postId),
    parentId: nstr(raw.parentId),
    authorName: str(raw.authorName),
    body: str(raw.body),
    createdAt: str(raw.createdAt),
    isAuthorReply: bool(raw.isAuthorReply, false),
  }
}

export function toAdminComment(raw: Maybe<Loose>): AdminComment | null {
  const comment = toPublicComment(raw)
  if (!comment || !raw) return null
  return {
    ...comment,
    status: toCommentStatus(raw.status),
    recaptchaScore: typeof raw.recaptchaScore === 'number' ? raw.recaptchaScore : null,
    postSlug: nstr(raw.postSlug),
    postLocale: raw.postLocale ? toLocale(raw.postLocale) : null,
    postTitle: nstr(raw.postTitle),
  }
}

export function toSettings(raw: Maybe<Loose>): SiteSettings {
  if (!raw) return defaultSettings
  return {
    authorName: str(raw.authorName, defaultSettings.authorName),
    authorJobTitle: str(raw.authorJobTitle, defaultSettings.authorJobTitle),
    bioTr: str(raw.bioTr, defaultSettings.bioTr),
    bioEn: str(raw.bioEn, defaultSettings.bioEn),
    avatarUrl: str(raw.avatarUrl, defaultSettings.avatarUrl),
    sameAs: strings(raw.sameAs),
    knowsAbout: raw.knowsAbout ? strings(raw.knowsAbout) : defaultSettings.knowsAbout,
    commentsEnabled: bool(raw.commentsEnabled, true),
    commentsAutoCloseDays:
      typeof raw.commentsAutoCloseDays === 'number' ? raw.commentsAutoCloseDays : null,
    recaptchaThreshold: num(raw.recaptchaThreshold, defaultSettings.recaptchaThreshold),
    blockedCrawlers: strings(raw.blockedCrawlers),
  }
}

/** Strip an admin post down to what visitors may see. */
export function adminToPublic(post: AdminPost): Post {
  const { status: _s, needsReview: _n, legacyHtml: _l, publishedAt, ...rest } = post
  return { ...rest, publishedAt: publishedAt ?? post.createdAt }
}

/** Visible to visitors: PUBLISHED or SCHEDULED, once publishedAt has passed. */
export function isLive(post: Pick<AdminPost, 'status' | 'publishedAt'>, now = new Date()): boolean {
  return (
    (post.status === 'PUBLISHED' || post.status === 'SCHEDULED') &&
    !!post.publishedAt &&
    new Date(post.publishedAt) <= now
  )
}

/** What the admin should see: a SCHEDULED post whose time passed is effectively PUBLISHED. */
export function effectiveStatus(post: Pick<AdminPost, 'status' | 'publishedAt'>, now = new Date()) {
  if (post.status === 'SCHEDULED' && isLive(post, now)) return 'PUBLISHED' as const
  return post.status
}

// ---------- External items (trail entries from connected sources)

/**
 * The entry's frame and payload, read but not validated: the trail runs `externalEntrySchema`
 * over it, the admin shows what the schema says.
 */
function toEntry(raw: Loose, href: unknown): StoredEntry | null {
  const payload = readJson(raw.payload)
  if (
    typeof raw.id !== 'string' ||
    !oneOf(EXTERNAL_SOURCES, raw.source) ||
    typeof raw.occurredAt !== 'string' ||
    !oneOf<CardSize>(CARD_SIZES, raw.size) ||
    !isRecord(payload)
  )
    return null
  const lang = nstr(raw.lang)
  return {
    source: raw.source,
    id: raw.id,
    occurredAt: raw.occurredAt,
    href: nstr(href),
    ...(lang ? { lang } : {}),
    size: raw.size,
    payload: payload as unknown,
  } as StoredEntry
}

function toTrailItemStatus(v: unknown): TrailItemStatus {
  return oneOf(TRAIL_ITEM_STATUSES, v) ? v : 'PENDING'
}

function toCaptions(v: unknown): Partial<Record<Locale, PhotoCaptions>> | undefined {
  const raw = { captions: readJson(v) } as Pick<TrailItem, 'captions'>
  const captions: Partial<Record<Locale, PhotoCaptions>> = {}
  for (const locale of LOCALES) {
    const words = captionsFor(raw, locale)
    if (words) captions[locale] = words
  }
  return Object.keys(captions).length > 0 ? captions : undefined
}

/** An `ExternalItem` row, from the admin API or straight from the table. */
export function toTrailItem(raw: Maybe<Loose>): TrailItem | null {
  if (!raw) return null
  const entry = toEntry(raw, raw.url)
  if (!entry) return null
  const captions = toCaptions(raw.captions)
  const copies = readCopies(readJson(raw.copies))
  const createdAt = str(raw.createdAt, entry.occurredAt)
  return {
    id: entry.id,
    status: toTrailItemStatus(raw.status),
    // Unknown values are dropped rather than defaulted: a locale decides which trail shows it.
    locales: LOCALES.filter((locale) => strings(raw.locales).includes(locale)),
    entry,
    ...(captions ? { captions } : {}),
    ...(copies ? { copies } : {}),
    approvedAt: nstr(raw.approvedAt),
    syncedAt: nstr(raw.syncedAt),
    createdAt,
    updatedAt: str(raw.updatedAt, createdAt),
  }
}

// ---------- Source state (one row per connected source)

const tally = (v: unknown): number =>
  Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0

function tallies(v: unknown): Record<string, number> {
  if (!isRecord(v)) return {}
  return Object.fromEntries(
    Object.entries(v)
      .map(([key, value]) => [key, tally(value)] as const)
      .filter(([, value]) => value > 0)
  )
}

function toSyncResult(v: unknown): SyncResult | null {
  const raw = readJson(v)
  if (!isRecord(raw) || typeof raw.ranAt !== 'string') return null
  const quota = Number.isInteger(raw.quota) && (raw.quota as number) >= 0 ? raw.quota : null
  return {
    trigger: raw.trigger === 'manual' ? 'manual' : 'schedule',
    ranAt: raw.ranAt,
    new: tally(raw.new),
    updated: tally(raw.updated),
    unchanged: tally(raw.unchanged),
    failed: tally(raw.failed),
    skipped: tallies(raw.skipped),
    unreadable: tally(raw.unreadable),
    unreadablePosts: (Array.isArray(raw.unreadablePosts) ? raw.unreadablePosts : [])
      .filter(isRecord)
      .slice(0, 10)
      .map((post) => ({ uri: nstr(post.uri), reason: str(post.reason) })),
    notes: tallies(raw.notes),
    keptImages: tally(raw.keptImages),
    held: tally(raw.held),
    pages: tally(raw.pages),
    caughtUp: bool(raw.caughtUp, true),
    ...(quota !== null ? { quota: quota as number } : {}),
  }
}

/** A `SourceState` row, from the admin API or straight from the table. */
export function toSourceState(raw: Maybe<Loose>): SourceState | null {
  if (!raw || !isPullSource(raw.id)) return null
  const settings = SETTINGS_SCHEMAS[raw.id].safeParse(readJson(raw.config))
  return {
    source: raw.id,
    enabled: raw.enabled === true,
    settings: settings.success ? settings.data : null,
    configuredAt: nstr(raw.configuredAt),
    cursor: nstr(raw.cursor),
    backfilledTo: nstr(raw.backfilledTo),
    lastRunAt: nstr(raw.lastRunAt),
    lastResult: toSyncResult(raw.lastResult),
    lastError: nstr(raw.lastError),
  }
}

/** What `syncSource` answered: the run's counts arrive as JSON text. */
export function toSyncOutcome(source: PullSource, raw: Maybe<Loose>): SyncOutcome {
  if (!raw) return { source, ran: false, result: null, error: 'The sync gave no answer.' }
  return {
    source,
    ran: raw.ran === true,
    result: toSyncResult(raw.result),
    error: nstr(raw.error),
  }
}

/** A `listTrailItems` item: already approved, for one trail, in its words, with its copies. */
export function toExternalEntry(raw: Maybe<Loose>): ExternalEntry | null {
  if (!raw) return null
  // Not validated yet: `parseExternalEntries` refuses anything that is not on the site.
  return toEntry(raw, raw.href) as ExternalEntry | null
}

const LOOKUP_REASONS = ['input', 'no-key', 'not-found', 'failed'] as const

/** What `lookUpYouTubeChannel` answered, as far as it can be read. */
export function toChannelLookup(raw: Maybe<Loose>): ChannelLookup {
  if (raw?.ok === true && typeof raw.channelId === 'string' && typeof raw.name === 'string') {
    const handle = nstr(raw.handle) ?? raw.name
    return { ok: true, channel: { channelId: raw.channelId, handle, name: raw.name } }
  }
  return {
    ok: false,
    reason: oneOf(LOOKUP_REASONS, raw?.reason) ? raw.reason : 'failed',
    error: nstr(raw?.error) ?? 'The lookup gave no answer. Try again.',
  }
}
