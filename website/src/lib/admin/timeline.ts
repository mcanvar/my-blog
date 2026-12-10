import {
  missingCopies,
  withCopiesForPreview,
  type MediaCopies,
  type RemoteMedia,
} from '../trail/copies'
import {
  CARD_SIZES,
  type CardSize,
  type ExternalEntry,
  type StoredEntry,
  type YouTubeKind,
} from '../trail/entry'
import {
  localizedEntry,
  unreadableContent,
  type PhotoCaptions,
  type TrailItem,
  type TrailItemStatus,
} from '../trail/item'
import {
  checkTrailItemChange,
  entryOfKind,
  withEntryChanges,
  type TrailItemPatch,
} from '../trail/moderation'
import { storedEntrySchema } from '../trail/schemas'
import { cardSizes } from '../trail/sizes'
import { LOCALES, type Locale } from '../types'

/** Items per page of the inbox: each one renders a live card. */
export const INBOX_PAGE_SIZE = 10

/**
 * What the inbox edits before it saves: the item's size, its trails, a photo's words and whether
 * a YouTube item is a Short or a video.
 */
export interface InboxDraft {
  size: CardSize
  locales: Locale[]
  /** Photos only: the words typed for each trail, as typed. */
  captions: Partial<Record<Locale, PhotoCaptions>>
  /** YouTube only: the card it is shown in; null for every other source. */
  kind: YouTubeKind | null
}

/** A YouTube item's kind as stored, when it can be read. */
function storedKind(entry: StoredEntry): YouTubeKind | null {
  if (entry.source !== 'youtube') return null
  const kind: unknown = (entry.payload as { kind?: unknown } | null)?.kind
  return kind === 'short' || kind === 'video' ? kind : null
}

export function initialDraft(item: TrailItem): InboxDraft {
  return {
    size: item.entry.size,
    locales: [...item.locales],
    captions: { ...item.captions },
    kind: storedKind(item.entry),
  }
}

/** The stored entry as the draft makes it: of the draft's kind, at the draft's size. */
export function draftEntry(item: TrailItem, draft: Pick<InboxDraft, 'kind' | 'size'>): StoredEntry {
  const kinded = draft.kind ? entryOfKind(item.entry, draft.kind) : item.entry
  return { ...kinded, size: draft.size } as StoredEntry
}

/**
 * The draft as another kind of card: a size that card comes in, the one it had when it can (see
 * `entryOfKind`).
 */
export function withDraftKind(item: TrailItem, draft: InboxDraft, kind: YouTubeKind): InboxDraft {
  const sized = { ...item.entry, size: draft.size } as StoredEntry
  return { ...draft, kind, size: entryOfKind(sized, kind).size }
}

function photoCount(entry: StoredEntry): number {
  return entry.source === 'google-photos' ? entry.payload.photos.length : 0
}

/** A trail's words for a photo item, with one alt text per photo, empty where none was typed. */
export function draftCaptions(item: TrailItem, draft: InboxDraft, locale: Locale): PhotoCaptions {
  const captions = draft.captions[locale]
  const alts = Array.from({ length: photoCount(item.entry) }, (_, i) => captions?.alts[i] ?? '')
  return { title: captions?.title ?? null, place: captions?.place ?? null, alts }
}

const text = (value: string | null | undefined) => value?.trim() || null

function sameCaptions(a: PhotoCaptions, b: PhotoCaptions | undefined, photos: number): boolean {
  if (text(a.title) !== text(b?.title) || text(a.place) !== text(b?.place)) return false
  return Array.from({ length: photos }).every(
    (_, i) => (text(a.alts[i]) ?? '') === (text(b?.alts[i]) ?? '')
  )
}

/** The change the draft makes to the stored item: only what differs, ready for the rules. */
export function draftPatch(item: TrailItem, draft: InboxDraft): TrailItemPatch {
  const patch: TrailItemPatch = {}
  if (draft.kind && draft.kind !== storedKind(item.entry)) patch.kind = draft.kind
  if (draft.size !== item.entry.size) patch.size = draft.size
  const locales = LOCALES.filter((locale) => draft.locales.includes(locale))
  if (locales.join() !== LOCALES.filter((l) => item.locales.includes(l)).join())
    patch.locales = locales
  if (item.entry.source === 'google-photos') {
    const photos = photoCount(item.entry)
    const captions: Partial<Record<Locale, PhotoCaptions>> = {}
    for (const locale of locales) {
      const typed = draftCaptions(item, draft, locale)
      if (!sameCaptions(typed, item.captions?.[locale], photos)) captions[locale] = typed
    }
    if (Object.keys(captions).length > 0) patch.captions = captions
  }
  return patch
}

export const isEmptyPatch = (patch: TrailItemPatch) => Object.keys(patch).length === 0

/** Why the shared rules refuse a change, empty when they accept it. */
export function changeProblems(item: TrailItem, patch: TrailItemPatch): string[] {
  const result = checkTrailItemChange(item, patch)
  return result.ok ? [] : result.reasons
}

/** Sources whose images the inbox copies to the site (see `copy-client.ts`). */
export const COPYING_SOURCES: readonly StoredEntry['source'][] = ['bluesky', 'youtube']

/**
 * What making the change takes: the images to copy to the site first, when the item is approved
 * after it (a YouTube item made another kind of card needs another picture), and every other
 * reason it cannot be made, as if those were copied already. Images of a source the inbox cannot
 * copy from are a reason.
 */
export function changePlan(
  item: TrailItem,
  patch: TrailItemPatch
): { toCopy: RemoteMedia[]; problems: string[] } {
  const approved = (patch.status ?? item.status) === 'APPROVED'
  const copying =
    approved && COPYING_SOURCES.includes(item.entry.source) && !unreadableContent(item.entry)
  const after = withEntryChanges(item.entry, patch)
  const toCopy = copying ? (missingCopies(after, item.copies) ?? []) : []
  const copies: MediaCopies = Object.fromEntries(
    toCopy.map(({ key }) => [key, { src: '/media/trail/to-copy.webp', width: 1000, height: 1000 }])
  )
  const change = toCopy.length > 0 ? { ...patch, copies } : patch
  return { toCopy, problems: changeProblems(item, change) }
}

/**
 * What approving the item with the draft's changes takes: the images Approve copies to the site
 * first, and every other reason it cannot be approved (see `changePlan`).
 */
export function approvalPlan(
  item: TrailItem,
  patch: TrailItemPatch
): { toCopy: RemoteMedia[]; problems: string[] } {
  return changePlan(item, { ...patch, status: 'APPROVED' })
}

/**
 * Why the stored entry cannot be shown at all, as the card gallery says it; null when it can. Its
 * source's images not being copied yet is no problem here: the admin previews them from there.
 */
export function entryProblem(entry: StoredEntry): string | null {
  const result = storedEntrySchema.safeParse(entry)
  if (result.success) return null
  const issues = result.error.issues.map(
    (issue) => `${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`
  )
  return [...new Set(issues)].join('; ')
}

/**
 * The entry as one trail would show it with the draft applied: what the live preview renders,
 * with images not copied yet still at their source (see `withCopiesForPreview`).
 */
export function previewEntry(item: TrailItem, draft: InboxDraft, locale: Locale): ExternalEntry {
  const entry = draftEntry(item, draft)
  const localized =
    entry.source === 'google-photos'
      ? localizedEntry(
          { entry, captions: { ...draft.captions, [locale]: draftCaptions(item, draft, locale) } },
          locale
        )
      : entry
  return withCopiesForPreview(localized, item.copies)
}

/** The sizes the card allows, in a fixed order so the choice does not move when it changes. */
export function sizeChoices(entry: StoredEntry): CardSize[] {
  const allowed = cardSizes(entry)
  return CARD_SIZES.filter((size) => allowed.includes(size))
}

/** The statuses an item can be moved to from where it is. A GONE item can only be deleted. */
export const STATUS_MOVES: Record<TrailItemStatus, TrailItemStatus[]> = {
  PENDING: ['APPROVED', 'HIDDEN'],
  APPROVED: ['HIDDEN', 'PENDING'],
  HIDDEN: ['APPROVED', 'PENDING'],
  GONE: [],
}

/**
 * Trails whose pages change when the patch is applied: an item that becomes or stops being
 * approved, or an approved item whose size, trails or words change.
 */
export function trailsTouched(
  before: Pick<TrailItem, 'status' | 'locales'>,
  patch: TrailItemPatch
): Locale[] {
  const after = { status: patch.status ?? before.status, locales: patch.locales ?? before.locales }
  if (before.status !== 'APPROVED' && after.status !== 'APPROVED') return []
  const changes =
    after.status !== before.status ||
    patch.size !== undefined ||
    patch.locales !== undefined ||
    patch.lang !== undefined ||
    patch.captions !== undefined ||
    patch.kind !== undefined
  if (!changes) return []
  return LOCALES.filter(
    (locale) => before.locales.includes(locale) || after.locales.includes(locale)
  )
}

/** The original's address when it is a safe link to open: https only. */
export function originalHref(entry: Pick<ExternalEntry, 'href'>): string | null {
  if (!entry.href) return null
  try {
    return new URL(entry.href).protocol === 'https:' ? entry.href : null
  } catch {
    return null
  }
}

/** The page asked for, kept within the pages there are, and where its items start. */
export function inboxPage(total: number, requested: unknown) {
  const totalPages = Math.max(1, Math.ceil(total / INBOX_PAGE_SIZE))
  const asked = typeof requested === 'string' && /^\d+$/.test(requested) ? Number(requested) : 1
  const page = Math.min(Math.max(asked, 1), totalPages)
  return { page, totalPages, start: (page - 1) * INBOX_PAGE_SIZE }
}

/** Page links to show: the first, the last and the ones around the current, gaps as null. */
export function pageLinks(page: number, totalPages: number): (number | null)[] {
  const shown = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter((n) => n >= 1 && n <= totalPages)
    .sort((a, b) => a - b)
  return shown.flatMap((n, i) => {
    const previous = shown[i - 1]
    if (previous === undefined || n === previous + 1) return [n]
    return n === previous + 2 ? [previous + 1, n] : [null, n]
  })
}
