import { describe, expect, it } from 'vitest'
import { MAP_SIZE, mapScene, seededRandom, type MapScene } from './map-scene'

const MID = MAP_SIZE / 2
const seeds = Array.from({ length: 300 }, (_, i) => `google-maps:review-${i}`)

type Point = [number, number]

/** Points along an SVG path made of M, Q, L and Z, ten per curve. */
function trace(d: string): Point[] {
  const out: Point[] = []
  let at: Point = [0, 0]
  for (const [, command, args] of d.matchAll(/([MQLZ])([^MQLZ]*)/g)) {
    const n = args!.trim() ? args!.trim().split(/\s+/).map(Number) : []
    if (command === 'M' || command === 'L') at = [n[0]!, n[1]!]
    if (command === 'Q') {
      const [cx, cy, x, y] = n as [number, number, number, number]
      for (let i = 1; i <= 10; i++) {
        const t = i / 10
        const u = 1 - t
        out.push([
          u * u * at[0] + 2 * u * t * cx + t * t * x,
          u * u * at[1] + 2 * u * t * cy + t * t * y,
        ])
      }
      at = [x, y]
      continue
    }
    if (command !== 'Z') out.push(at)
  }
  return out
}

const paths = (scene: MapScene) => [
  ...scene.parks,
  ...(scene.water ? [scene.water.d] : []),
  ...scene.majorRoads,
  ...scene.minorRoads,
]

const distanceToMiddle = ([x, y]: Point) => Math.hypot(x - MID, y - MID)

describe('seededRandom', () => {
  it('repeats for a seed and stays in [0, 1)', () => {
    const a = seededRandom('x')
    const b = seededRandom('x')
    for (let i = 0; i < 100; i++) {
      const value = a()
      expect(value).toBe(b())
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
    expect(seededRandom('x')()).not.toBe(seededRandom('y')())
  })
})

describe('mapScene', () => {
  it('draws the same map for the same review', () => {
    expect(mapScene('google-maps:a')).toEqual(mapScene('google-maps:a'))
  })

  it('draws a different map for every review', () => {
    const drawn = new Set(seeds.map((seed) => JSON.stringify(mapScene(seed))))
    expect(drawn.size).toBe(seeds.length)
  })

  it('writes well-formed paths that stay near the drawing', () => {
    for (const seed of seeds) {
      for (const d of paths(mapScene(seed))) {
        expect(d).toMatch(/^M-?\d/)
        expect(d).not.toMatch(/NaN|Infinity/)
        for (const [x, y] of trace(d)) {
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true)
          expect(Math.abs(x - MID)).toBeLessThan(MAP_SIZE)
          expect(Math.abs(y - MID)).toBeLessThan(MAP_SIZE)
        }
      }
    }
  })

  it('varies which features a neighbourhood has', () => {
    const scenes = seeds.map(mapScene)
    const kinds = new Set(scenes.map((scene) => scene.water?.kind ?? 'none'))
    expect(kinds).toEqual(new Set(['river', 'lake', 'none']))
    expect(new Set(scenes.map((scene) => scene.parks.length))).toEqual(new Set([1, 2]))
    expect(new Set(scenes.map((scene) => scene.majorRoads.length))).toEqual(new Set([2, 3]))
    for (const scene of scenes) expect(scene.minorRoads.length).toBeLessThanOrEqual(14)
    expect(scenes.some((scene) => scene.minorRoads.length >= 4)).toBe(true)
  })

  it('runs roads past the place and keeps water out from under the pin', () => {
    for (const seed of seeds) {
      const scene = mapScene(seed)
      const nearest = (d: string) => Math.min(...trace(d).map(distanceToMiddle))
      expect(nearest(scene.majorRoads[0]!)).toBeLessThan(25)
      expect(nearest(scene.majorRoads[1]!)).toBeLessThan(60)
      if (scene.water) expect(nearest(scene.water.d)).toBeGreaterThan(10)
    }
  })

  it('puts every park where a wide strip or a tall tile shows it', () => {
    for (const seed of seeds) {
      for (const park of mapScene(seed).parks) {
        const inStrip = trace(park).some(
          ([x, y]) => Math.abs(y - MID) < 32 && Math.abs(x - MID) < MID
        )
        const inTile = trace(park).some(
          ([x, y]) => Math.abs(x - MID) < 60 && Math.abs(y - MID) < MID
        )
        expect(inStrip || inTile).toBe(true)
      }
    }
  })
})
