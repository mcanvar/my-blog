/*
 * What an image's first bytes say it is. A copy is judged by these, never by the type a server
 * says it sent.
 */

/** Raster formats the site copies from other hosts. SVG and everything else are refused. */
export const RASTER_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
export type RasterType = (typeof RASTER_TYPES)[number]

const at = (bytes: Uint8Array, offset: number, signature: readonly number[]) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b)
const text = (value: string) => [...value].map((c) => c.charCodeAt(0))

const RIFF = text('RIFF')
const WEBP = text('WEBP')

/** The raster format the bytes start with, or null. */
export function rasterType(bytes: Uint8Array): RasterType | null {
  if (at(bytes, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (at(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (at(bytes, 0, RIFF) && at(bytes, 8, WEBP)) return 'image/webp'
  if (at(bytes, 0, text('GIF87a')) || at(bytes, 0, text('GIF89a'))) return 'image/gif'
  return null
}

/** Bytes enough for `webpSize`. */
export const WEBP_HEADER_BYTES = 30

/**
 * A WebP file's pixel size, read from its header (lossy, lossless or extended); null when the
 * bytes are not the start of a WebP file.
 */
export function webpSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < WEBP_HEADER_BYTES || rasterType(bytes) !== 'image/webp') return null
  const u16 = (o: number) => bytes[o]! | (bytes[o + 1]! << 8)
  const u24 = (o: number) => u16(o) | (bytes[o + 2]! << 16)
  if (at(bytes, 12, text('VP8 '))) {
    if (!at(bytes, 23, [0x9d, 0x01, 0x2a])) return null
    return { width: u16(26) & 0x3fff, height: u16(28) & 0x3fff }
  }
  if (at(bytes, 12, text('VP8L'))) {
    if (bytes[20] !== 0x2f) return null
    const bits = (u24(21) | (bytes[24]! << 24)) >>> 0
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (at(bytes, 12, text('VP8X'))) return { width: u24(24) + 1, height: u24(27) + 1 }
  return null
}
