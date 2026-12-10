import type { PostSummary } from '../types'

export const EXTERNAL_SOURCES = ['bluesky', 'youtube', 'google-photos', 'google-maps'] as const
export type ExternalSource = (typeof EXTERNAL_SOURCES)[number]
export type TrailSource = 'post' | ExternalSource

/** Columns x rows on the two-row trail grid. */
export const CARD_SIZES = ['1x1', '2x1', '1x2', '2x2'] as const
export type CardSize = (typeof CARD_SIZES)[number]

/** `src` is a site media path (`/media/...`), or a data URI in fixtures. Dimensions are required. */
export interface TrailImage {
  src: string
  width: number
  height: number
  alt: string
}

/** `avatar`: a site media path or the site's own avatar URL. */
export interface TrailAuthor {
  name: string
  handle: string
  url: string
  avatar: string | null
}

/**
 * An image as a stored item may hold it before it is copied to the site: also a remote address of
 * a shape its source allows, whose size is what the source said (Bluesky: the aspect ratio of an
 * image or video) or unknown (a link card's thumbnail). Copying gives it the real size.
 */
export type StoredImage = Omit<TrailImage, 'width' | 'height'> &
  Partial<Pick<TrailImage, 'width' | 'height'>>

/** `Image` is `StoredImage` for a stored item, which may still point at Bluesky. */
export interface BlueskyPayload<Image extends StoredImage = TrailImage> {
  author: TrailAuthor
  text: string
  /** Ranges of `text` to style as link, mention or hashtag. UTF-16 offsets, sorted, not overlapping. */
  facets: { start: number; end: number; kind: 'link' | 'mention' | 'tag' }[]
  images: Image[] // 0 to 4
  external: {
    url: string
    domain: string
    title: string
    description: string
    thumb: Image | null
  } | null
  quote: { author: TrailAuthor; text: string; url: string; occurredAt: string } | null
  /** A video, shown as its still frame; the still's alt is the video's alt text. */
  video: { still: Image } | null
  /** Further posts by the author in the same thread, collapsed behind "Show thread". */
  threadMore: number
  stats: { replies: number; reposts: number; likes: number }
}
export type StoredBlueskyPayload = BlueskyPayload<StoredImage>

export const YOUTUBE_KINDS = ['short', 'video'] as const
export type YouTubeKind = (typeof YOUTUBE_KINDS)[number]

/**
 * A YouTube Short or an ordinary video. `Image` is `StoredImage` for a stored item, which may
 * still point at YouTube's images. The card draws `frame` for a Short that has one and
 * `thumbnail` otherwise; a public entry has the one it draws, the other may be null.
 */
export interface YouTubePayload<Image extends StoredImage = TrailImage> {
  videoId: string
  /** Which card shows it; the one field the inbox may correct. */
  kind: YouTubeKind
  title: string
  /** The start of the description, as much as a card shows; may be empty. */
  description: string
  channel: TrailAuthor
  /** The video's 16:9 thumbnail. */
  thumbnail: Image | null
  /** A Short's vertical 9:16 frame; null for a video, or a Short YouTube has none for. */
  frame: Image | null
  durationSeconds: number
  stats: { views: number; likes: number }
}
export type StoredYouTubePayload = YouTubePayload<StoredImage>

export interface PhotosPayload {
  title: string | null
  place: string | null
  /** One photo is a single; two or more are a "moment" (the card shows up to five). */
  photos: TrailImage[]
  /** Photos in the moment; at least `photos.length`. */
  total: number
  /** Ready to print, e.g. "Pixel 9 Pro · ƒ/1.7 · ISO 50". */
  camera: string | null
}

export interface MapsPayload {
  place: { name: string; category: string | null; locality: string }
  reviewer: { name: string; avatar: string | null; localGuide: boolean; reviewCount: number | null }
  rating: number // integer 1 to 5
  text: string
  aspects: { label: string; rating: number }[] // "Food 5", from the export
  photos: TrailImage[]
  likes: number
}

interface EntryBase {
  /** Unique across sources: the post id, or `${source}:${externalId}`. */
  id: string
  /** ISO time it happened at the source. Sort key, and the year it is filed under. */
  occurredAt: string
  /** Where a click goes: the post path, the original's https URL, or null when the card opens a viewer. */
  href: string | null
}

export interface PostEntry extends EntryBase {
  source: 'post'
  href: string
  post: PostSummary
}

interface ExternalBase<S extends ExternalSource, P> extends EntryBase {
  source: S
  /** BCP 47 language of the entry's own text; absent for wordless entries. */
  lang?: string
  /** Size chosen for it (later: in the approval inbox). The packer may give it another allowed size. */
  size: CardSize
  payload: P
}
export type BlueskyEntry = ExternalBase<'bluesky', BlueskyPayload>
export type YouTubeEntry = ExternalBase<'youtube', YouTubePayload>
export type PhotosEntry = ExternalBase<'google-photos', PhotosPayload>
export type MapsEntry = ExternalBase<'google-maps', MapsPayload>
export type ExternalEntry = BlueskyEntry | YouTubeEntry | PhotosEntry | MapsEntry
export type TrailEntry = PostEntry | ExternalEntry

/**
 * An entry as stored, which is what the admin moderates: a Bluesky or YouTube entry may still
 * point at its source's images. Only `withCopies` turns it into an `ExternalEntry` a visitor may
 * see.
 */
export type StoredBlueskyEntry = ExternalBase<'bluesky', StoredBlueskyPayload>
export type StoredYouTubeEntry = ExternalBase<'youtube', StoredYouTubePayload>
export type StoredEntry = StoredBlueskyEntry | StoredYouTubeEntry | PhotosEntry | MapsEntry

export function isPostEntry(entry: TrailEntry): entry is PostEntry {
  return entry.source === 'post'
}
