import { deflateSync } from 'node:zlib'

/*
 * Small landscapes as real PNG files, for the fixtures' stand-in of Bluesky's image CDN: copying
 * an image decodes and re-encodes it, so it has to be a raster image, not the SVG scenes the
 * fixture trail draws with. Deterministic: the same seed gives the same file.
 */

type Rgb = [number, number, number]

const PALETTES: { sky: [Rgb, Rgb]; sun: Rgb; ridges: [Rgb, Rgb, Rgb] }[] = [
  {
    sky: [
      [134, 191, 228],
      [214, 236, 245],
    ],
    sun: [255, 251, 232],
    ridges: [
      [165, 192, 204],
      [78, 120, 90],
      [45, 77, 57],
    ],
  },
  {
    sky: [
      [61, 65, 111],
      [239, 159, 106],
    ],
    sun: [255, 212, 156],
    ridges: [
      [141, 107, 132],
      [94, 75, 108],
      [31, 27, 49],
    ],
  },
  {
    sky: [
      [233, 184, 166],
      [251, 227, 200],
    ],
    sun: [255, 243, 220],
    ridges: [
      [199, 161, 166],
      [108, 90, 117],
      [62, 54, 82],
    ],
  },
  {
    sky: [
      [195, 206, 201],
      [238, 241, 238],
    ],
    sun: [255, 255, 255],
    ridges: [
      [166, 180, 173],
      [86, 109, 98],
      [51, 70, 61],
    ],
  },
  {
    sky: [
      [238, 210, 155],
      [249, 236, 210],
    ],
    sun: [255, 246, 222],
    ridges: [
      [214, 160, 112],
      [160, 92, 54],
      [92, 52, 38],
    ],
  },
]

const CRC = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  out.set(data, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

function hash(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0
  return h
}

/** A `width` × `height` PNG of a ridge landscape under a sky, chosen by `seed`. */
export function landscapePng(width: number, height: number, seed: string): Uint8Array {
  const h = hash(seed)
  const palette = PALETTES[h % PALETTES.length]!
  const phase = (h >>> 8) / 0xffffff
  const ridges = [0.55, 0.68, 0.82].map((base, i) =>
    Float32Array.from({ length: width }, (_, x) => {
      const t = x / width
      const wave =
        Math.sin((t * (2 + i) + phase * (i + 1)) * Math.PI * 2) * 0.06 +
        Math.sin((t * (7 + i * 3) + phase) * Math.PI * 2) * 0.015
      return (base + wave) * height
    })
  )
  const sun = { x: width * (0.2 + phase * 0.6), y: height * 0.3, r: Math.min(width, height) * 0.07 }
  const row = 1 + width * 3
  const raw = new Uint8Array(row * height)
  for (let y = 0; y < height; y++) {
    const t = y / height
    const sky = palette.sky[0].map((c, i) => Math.round(c + (palette.sky[1][i]! - c) * t)) as Rgb
    for (let x = 0; x < width; x++) {
      let color = sky
      for (let i = ridges.length - 1; i >= 0; i--) {
        if (y >= ridges[i]![x]!) {
          color = palette.ridges[i]!
          break
        }
      }
      if (color === sky && (x - sun.x) ** 2 + (y - sun.y) ** 2 < sun.r ** 2) color = palette.sun
      raw.set(color, y * row + 1 + x * 3)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 3 })),
    chunk('IEND', new Uint8Array()),
  ])
}
