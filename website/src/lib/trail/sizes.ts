import type { CardSize, StoredEntry, TrailEntry } from './entry'

/** A list's length; 0 where a half-written stored payload has no list, so sizes never throw. */
const count = (list: unknown) => (Array.isArray(list) ? list.length : 0)

function photoSizes(photos: unknown): CardSize[] {
  const first = (Array.isArray(photos) ? photos[0] : undefined) as
    { width?: unknown; height?: unknown } | null | undefined
  if (count(photos) > 1 || !first) return ['2x1', '2x2', '1x2']
  const ratio = Number(first.width) / Number(first.height)
  if (ratio >= 1.2) return ['2x1', '1x1', '2x2', '1x2']
  if (ratio <= 0.85) return ['1x2', '1x1', '2x2']
  return ['1x1', '2x2', '1x2']
}

function externalSizes(entry: StoredEntry): CardSize[] {
  switch (entry.source) {
    case 'bluesky':
      // A video shows its still frame, sized and cropped like an image.
      if (count(entry.payload?.images) > 0 || entry.payload?.video) return ['1x2', '2x1', '2x2']
      if (entry.payload?.external) return ['2x1', '1x2']
      return ['1x1', '2x1', '1x2']
    case 'youtube':
      // A Short is a 9:16 frame; a video a 16:9 thumbnail with its title beside or under it.
      return entry.payload?.kind === 'video' ? ['2x1', '2x2', '1x1', '1x2'] : ['2x2', '1x2']
    case 'google-photos':
      return photoSizes(entry.payload?.photos)
    case 'google-maps':
      return count(entry.payload?.photos) > 0 ? ['1x2', '2x1'] : ['1x1', '1x2', '2x1']
  }
}

/**
 * Sizes an entry's card supports, by preference; the first is its default. An external entry's
 * own `size` goes first when the card supports it. Every list contains `1x2`, the phone shape.
 */
export function cardSizes(entry: TrailEntry | StoredEntry): CardSize[] {
  if (entry.source === 'post') {
    return entry.post.cover ? ['1x2', '2x1', '1x1'] : ['2x1', '1x1', '1x2']
  }
  const sizes = externalSizes(entry)
  if (!sizes.includes(entry.size)) return sizes
  return [entry.size, ...sizes.filter((size) => size !== entry.size)]
}

/** The size a new item's card gets, whatever size it holds now. */
export function defaultCardSize(entry: Pick<StoredEntry, 'source' | 'payload'>): CardSize {
  return externalSizes(entry as StoredEntry)[0]!
}
