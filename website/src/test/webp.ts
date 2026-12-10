/** Bytes of files, for tests: strings as ASCII, arrays as bytes. */
export const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(
    parts.flatMap((part) => (typeof part === 'string' ? [...Buffer.from(part)] : part))
  )

const u16 = (n: number) => [n & 0xff, n >> 8]
const u24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, n >> 16]
const pad = (n: number) => Array<number>(n).fill(0)

/** The first bytes of WebP files as encoders write them, for a `width` × `height` image. */
export const webpHeader = {
  lossy: (width: number, height: number) =>
    bytes(
      'RIFF',
      pad(4),
      'WEBP',
      'VP8 ',
      pad(4),
      [0x10, 0x02, 0x00],
      [0x9d, 0x01, 0x2a],
      u16(width),
      u16(height)
    ),
  lossless: (width: number, height: number) => {
    const bits = ((width - 1) | ((height - 1) << 14)) >>> 0
    const packed = [bits & 0xff, (bits >>> 8) & 0xff, (bits >>> 16) & 0xff, bits >>> 24]
    return bytes('RIFF', pad(4), 'WEBP', 'VP8L', pad(4), [0x2f], packed, pad(5))
  },
  extended: (width: number, height: number) =>
    bytes(
      'RIFF',
      pad(4),
      'WEBP',
      'VP8X',
      [10, 0, 0, 0],
      [0x20, 0, 0, 0],
      u24(width - 1),
      u24(height - 1)
    ),
}

export const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0], pad(60))
export const PNG = bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], pad(60))
