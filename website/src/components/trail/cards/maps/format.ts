/** Filled stars out of five; the schema allows 1 to 5, the drawing never trusts that. */
export function filledStars(rating: number): number {
  if (!Number.isFinite(rating)) return 0
  return Math.min(5, Math.max(0, Math.round(rating)))
}

/* Google's letter avatars, in shades that keep a white letter at 4.5:1. */
const AVATAR_COLORS = ['#1a73e8', '#c5221f', '#137333', '#8430ce', '#b06000', '#007b83'] as const

/** A reviewer without a photo gets a letter on a colour, picked from the name like Google does. */
export function letterAvatar(name: string): { letter: string; color: string } {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  const [first = '?'] = name.trim()
  return {
    letter: first.toLocaleUpperCase(),
    color: AVATAR_COLORS[hash % AVATAR_COLORS.length]!,
  }
}

export const MAX_THUMBNAILS = 2

/** The photos the card shows, and how many more the last one stands for ("+N"). */
export function thumbnails<T>(photos: readonly T[]): { shown: T[]; more: number } {
  return {
    shown: photos.slice(0, MAX_THUMBNAILS),
    more: Math.max(0, photos.length - MAX_THUMBNAILS),
  }
}
