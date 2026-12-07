import type { CardSize, ExternalEntry, TrailEntry } from './entry'

function photoSizes(photos: { width: number; height: number }[]): CardSize[] {
  const [first] = photos
  if (photos.length > 1 || !first) return ['2x1', '2x2', '1x2']
  const ratio = first.width / first.height
  if (ratio >= 1.2) return ['2x1', '1x1', '2x2', '1x2']
  if (ratio <= 0.85) return ['1x2', '1x1', '2x2']
  return ['1x1', '2x2', '1x2']
}

function externalSizes(entry: ExternalEntry): CardSize[] {
  switch (entry.source) {
    case 'bluesky':
      if (entry.payload.images.length > 0) return ['1x2', '2x1', '2x2']
      if (entry.payload.external) return ['2x1', '1x2']
      return ['1x1', '2x1', '1x2']
    case 'youtube':
      return ['2x2', '1x2']
    case 'google-photos':
      return photoSizes(entry.payload.photos)
    case 'google-maps':
      return entry.payload.photos.length > 0 ? ['1x2', '2x1'] : ['1x1', '1x2', '2x1']
  }
}

/**
 * Sizes an entry's card supports, by preference; the first is its default. An external entry's
 * own `size` goes first when the card supports it. Every list contains `1x2`, the phone shape.
 */
export function cardSizes(entry: TrailEntry): CardSize[] {
  if (entry.source === 'post') {
    return entry.post.cover ? ['1x2', '2x1', '1x1'] : ['2x1', '1x1', '1x2']
  }
  const sizes = externalSizes(entry)
  if (!sizes.includes(entry.size)) return sizes
  return [entry.size, ...sizes.filter((size) => size !== entry.size)]
}
