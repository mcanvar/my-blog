import type { TrailImage } from '../../trail/entry'
import type { Locale } from '../../types'

/*
 * Stand-ins for real photos in fixtures: small, deterministic SVG landscapes as data URIs, so the
 * fixture trail needs no network and no binary files. The alt text says what they are.
 */

export type SceneShape = 'landscape' | 'portrait' | 'square' | 'tall' | 'wide' | 'video'
export type SceneMood = 'dawn' | 'day' | 'dusk' | 'night' | 'mist' | 'autumn'

export interface SceneOptions {
  shape?: SceneShape
  mood?: SceneMood
  water?: boolean
  fog?: boolean
  locale?: Locale
}

/** Pixel size each shape claims; the drawing itself is a tenth of that. */
const SHAPES: Record<SceneShape, [number, number]> = {
  landscape: [1600, 1000],
  portrait: [1000, 1500],
  square: [1200, 1200],
  tall: [1080, 1920],
  wide: [1200, 630],
  video: [1280, 720],
}

interface Palette {
  sky: [string, string]
  light: string
  ridges: [string, string, string, string]
  water: string
  en: string
  tr: string
}

const PALETTES: Record<SceneMood, Palette> = {
  dawn: {
    sky: ['#e9b8a6', '#fbe3c8'],
    light: '#fff3dc',
    ridges: ['#c7a1a6', '#9b7d90', '#6c5a75', '#3e3652'],
    water: '#8f7d96',
    en: 'at dawn',
    tr: 'şafak vaktinde',
  },
  day: {
    sky: ['#86bfe4', '#d6ecf5'],
    light: '#fffbe8',
    ridges: ['#a5c0cc', '#7e9f8c', '#4e785a', '#2d4d39'],
    water: '#5d97ad',
    en: 'under a clear sky',
    tr: 'açık gökyüzü altında',
  },
  dusk: {
    sky: ['#3d416f', '#ef9f6a'],
    light: '#ffd49c',
    ridges: ['#8d6b84', '#5e4b6c', '#3b3151', '#1f1b31'],
    water: '#6a5574',
    en: 'at dusk',
    tr: 'gün batımında',
  },
  night: {
    sky: ['#0f1b33', '#2e416a'],
    light: '#e6ecf5',
    ridges: ['#36486d', '#27375b', '#1b2745', '#10192f'],
    water: '#22345a',
    en: 'at night',
    tr: 'gece vakti',
  },
  mist: {
    sky: ['#c3cec9', '#eef1ee'],
    light: '#ffffff',
    ridges: ['#a6b4ad', '#7e9389', '#566d62', '#33463d'],
    water: '#8fa6a0',
    en: 'in the mist',
    tr: 'sisli havada',
  },
  autumn: {
    sky: ['#eed29b', '#f9ecd2'],
    light: '#fff5da',
    ridges: ['#d1a169', '#ae6d3e', '#7b492a', '#482b1b'],
    water: '#9a8466',
    en: 'in autumn colours',
    tr: 'sonbahar renklerinde',
  },
}

const MOODS = Object.keys(PALETTES) as SceneMood[]

function random(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function ridge(rand: () => number, w: number, base: number, amp: number, smooth: boolean): string {
  const steps = smooth ? 4 : 7
  const dx = w / steps
  const y = () => Math.round(base + (rand() - 0.5) * amp)
  let d = `M0 ${y()}`
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(i * dx)
    d += smooth ? `Q${Math.round(x - dx / 2)} ${y()} ${x} ${y()}` : `L${x} ${y()}`
  }
  return d
}

function alt(mood: SceneMood, water: boolean, fog: boolean, locale: Locale): string {
  const p = PALETTES[mood]
  if (locale === 'tr') {
    const light = mood === 'night' ? 'ay' : mood === 'day' ? 'güneş' : 'alçak bir güneş'
    const extras = [light, water ? 'bir göl' : '', fog ? 'vadilerde sis' : '']
    return `Çizim: ${p.tr} dağ sırtları, ${extras.filter(Boolean).join(', ')}.`
  }
  const light = mood === 'night' ? 'the moon' : mood === 'day' ? 'the sun' : 'a low sun'
  const extras = [light, water ? 'a lake' : '', fog ? 'fog in the valleys' : '']
  return `Illustration of mountain ridges ${p.en}, with ${extras.filter(Boolean).join(', ')}.`
}

export function scene(seed: string, options: SceneOptions = {}): TrailImage {
  const rand = random(seed)
  const shape = options.shape ?? 'landscape'
  const mood = options.mood ?? MOODS[Math.floor(rand() * MOODS.length)]!
  const water = options.water ?? rand() < 0.35
  const fog = options.fog ?? (mood === 'mist' || rand() < 0.2)
  const p = PALETTES[mood]
  const moon = mood === 'night'
  const [width, height] = SHAPES[shape]
  const w = width / 10
  const h = height / 10
  const horizon = water ? h * (h > w ? 0.8 : 0.7) : h

  let body = `<rect width='${w}' height='${h}' fill='url(#s)'/>`
  if (moon)
    for (let i = 0; i < 6; i++)
      body += `<circle cx='${Math.round(rand() * w)}' cy='${Math.round(rand() * h * 0.35)}' r='.4' fill='#fff' opacity='.7'/>`
  const sunX = Math.round(w * (0.2 + rand() * 0.6))
  const sunY = Math.round(h * (moon ? 0.18 : 0.3 + rand() * 0.12))
  const r = Math.round(Math.min(w, h) * 0.07)
  body += `<circle cx='${sunX}' cy='${sunY}' r='${r * 2}' fill='${p.light}' opacity='.25'/>`
  body += `<circle cx='${sunX}' cy='${sunY}' r='${r}' fill='${p.light}'/>`

  const layers = water ? 3 : 4
  for (let k = 0; k < layers; k++) {
    const base = horizon * (0.5 + k * (water ? 0.13 : 0.12))
    const amp = h * (0.3 - k * 0.06)
    body += `<path d='${ridge(rand, w, base, amp, k >= 2)}V${h}H0Z' fill='${p.ridges[k]}'/>`
    if (fog && k === 1)
      body += `<rect y='${Math.round(base)}' width='${w}' height='${h}' fill='${p.sky[1]}' opacity='.35'/>`
  }
  if (water) {
    const top = Math.round(horizon)
    body += `<rect y='${top}' width='${w}' height='${h - top}' fill='${p.water}'/>`
    body += `<rect x='${sunX - r * 2}' y='${top + 2}' width='${r * 4}' height='1' fill='${p.light}' opacity='.5'/>`
    body += `<rect x='${sunX - r}' y='${top + 5}' width='${r * 2}' height='1' fill='${p.light}' opacity='.35'/>`
  }

  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' preserveAspectRatio='xMidYMid slice'>` +
    `<defs><linearGradient id='s' x2='0' y2='1'><stop stop-color='${p.sky[0]}'/><stop offset='1' stop-color='${p.sky[1]}'/></linearGradient></defs>` +
    `${body}</svg>`
  const src = `data:image/svg+xml,${svg.replace(/[%#<>]/g, (c) => encodeURIComponent(c))}`
  return { src, width, height, alt: alt(mood, water, fog, options.locale ?? 'en') }
}
