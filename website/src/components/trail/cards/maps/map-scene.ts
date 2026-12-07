/*
 * The little street map at the top of a review card. Google's tiles may not be stored and the
 * payload carries no coordinates, so the site draws a plausible neighbourhood of its own, seeded by
 * the entry id: the same review always gets the same map, and neighbours get different ones.
 *
 * The drawing is a square around the place, which sits in the middle. Cards crop it to a wide strip
 * or a tall tile (`preserveAspectRatio="xMidYMid slice"`), so every feature is placed to cross the
 * middle band in both directions.
 */

export const MAP_SIZE = 240
const MID = MAP_SIZE / 2

export type MapWater = { kind: 'river'; d: string; width: number } | { kind: 'lake'; d: string }

export interface MapScene {
  parks: string[]
  water: MapWater | null
  /** Drawn with a casing. */
  majorRoads: string[]
  minorRoads: string[]
}

type Point = [number, number]

/** FNV-1a into mulberry32: small, fast and the same on the server and in the browser. */
export function seededRandom(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const round = (n: number) => Math.round(n * 10) / 10
const fmt = ([x, y]: Point) => `${round(x)} ${round(y)}`
const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** A smooth curve through the midpoints of `points`, from the first point to the last. */
function openPath(points: Point[]): string {
  const [first, ...rest] = points
  let d = `M${fmt(first!)}`
  for (let i = 0; i < rest.length - 1; i++) {
    d += `Q${fmt(rest[i]!)} ${fmt(mid(rest[i]!, rest[i + 1]!))}`
  }
  return `${d}L${fmt(rest[rest.length - 1]!)}`
}

/** The same, closed: a blob around its points. */
function closedPath(points: Point[]): string {
  const n = points.length
  let d = `M${fmt(mid(points[n - 1]!, points[0]!))}`
  for (let i = 0; i < n; i++)
    d += `Q${fmt(points[i]!)} ${fmt(mid(points[i]!, points[(i + 1) % n]!))}`
  return `${d}Z`
}

function blob(rand: () => number, center: Point, radius: number): string {
  const count = 7
  const turn = rand() * Math.PI * 2
  const points: Point[] = []
  for (let i = 0; i < count; i++) {
    const angle = turn + (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.5
    const r = radius * (0.72 + rand() * 0.5)
    points.push([center[0] + Math.cos(angle) * r, center[1] + Math.sin(angle) * r])
  }
  return closedPath(points)
}

/**
 * A line across the whole drawing at `angle` (radians, 0 runs left to right), passing `offset`
 * from the middle, bent by up to `bend` and wiggled by up to `wiggle` at each of its `steps`.
 */
function crossing(
  rand: () => number,
  angle: number,
  offset: number,
  bend: number,
  wiggle: number,
  steps: number
): Point[] {
  const ux = Math.cos(angle)
  const uy = Math.sin(angle)
  const reach = MAP_SIZE * 0.8
  const curve = (rand() - 0.5) * 2 * bend
  const points: Point[] = []
  for (let i = 0; i <= steps; i++) {
    const t = -reach + (2 * reach * i) / steps
    const along = t / reach
    const shift = offset + curve * (1 - along * along) + (rand() - 0.5) * 2 * wiggle
    points.push([MID + ux * t - uy * shift, MID + uy * t + ux * shift])
  }
  return points
}

const between = (rand: () => number, min: number, max: number) => min + rand() * (max - min)
const side = (rand: () => number) => (rand() < 0.5 ? -1 : 1)
const DEG = Math.PI / 180

/** The map for one review. Deterministic: the same seed draws the same map. */
export function mapScene(seed: string): MapScene {
  const rand = seededRandom(seed)

  const parks: string[] = []
  const parkCount = 1 + Math.floor(rand() * 2)
  const parkTurn = rand() * Math.PI * 2
  for (let i = 0; i < parkCount; i++) {
    const angle = parkTurn + i * Math.PI * between(rand, 0.7, 1.3)
    const distance = between(rand, 48, 92)
    const center: Point = [
      MID + Math.cos(angle) * distance,
      MID + Math.sin(angle) * distance * 0.55,
    ]
    parks.push(blob(rand, center, between(rand, 26, 44)))
  }

  let water: MapWater | null = null
  const kind = rand()
  if (kind < 0.5) {
    const angle = between(rand, -28, 28) * DEG
    const offset = side(rand) * between(rand, 28, 44)
    water = {
      kind: 'river',
      d: openPath(crossing(rand, angle, offset, 10, 5, 6)),
      width: Math.round(between(rand, 7, 11)),
    }
  } else if (kind < 0.8) {
    const angle = (rand() < 0.5 ? 0 : 180) * DEG + between(rand, -22, 22) * DEG
    const distance = between(rand, 58, 86)
    const center: Point = [MID + Math.cos(angle) * distance, MID + Math.sin(angle) * distance]
    water = { kind: 'lake', d: blob(rand, center, between(rand, 20, 30)) }
  }

  // Streets follow a grid turned by `grain`: one major road runs past the place and another
  // crosses near it; now and then an avenue cuts across.
  const grain = between(rand, -25, 25) * DEG
  const along = side(rand) * between(rand, 5, 14)
  const across = side(rand) * between(rand, 14, 48)
  const majorRoads = [
    openPath(crossing(rand, grain + between(rand, -5, 5) * DEG, along, 6, 2, 3)),
    openPath(crossing(rand, grain + (90 + between(rand, -8, 8)) * DEG, across, 14, 2, 3)),
  ]
  if (rand() < 0.4) {
    const angle = grain + side(rand) * between(rand, 35, 55) * DEG
    majorRoads.push(openPath(crossing(rand, angle, side(rand) * between(rand, 40, 75), 8, 2, 3)))
  }

  // Side streets: a block size, then a few of the grid lines in each direction.
  const block = between(rand, 30, 42)
  const minorRoads: string[] = []
  for (const [turn, major] of [
    [0, along],
    [90, across],
  ] as const) {
    const phase = rand() * block
    for (let k = -3; k <= 3; k++) {
      const offset = phase + k * block
      if (Math.abs(offset - major) < block * 0.6 || rand() < 0.45) continue
      const angle = grain + (turn + between(rand, -3, 3)) * DEG
      minorRoads.push(openPath(crossing(rand, angle, offset, 3, 0.5, 2)))
    }
  }

  return { parks, water, majorRoads, minorRoads }
}
