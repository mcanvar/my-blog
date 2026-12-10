#!/usr/bin/env tsx
/**
 * How long a production build lets each route be cached (run by `npm run verify` after its build):
 *
 * - the routes that carry external entries (the homepage of each locale, its later pages, the
 *   trail API) are not prerendered, and their answers allow no cache, or one within
 *   `TRAIL_FRESHNESS`, with no stale answers beyond it. A hidden item then leaves every trail
 *   within a bound, whatever the traffic and however many instances or CDN locations there are;
 * - no prerendered file holds an external entry;
 * - the routes that carry none (tag trails, the archive, post pages, feeds, the sitemap) keep the
 *   caching they had.
 *
 *   BLOG_DATA_SOURCE=fixtures npx next build && npx tsx scripts/check-trail-caching.ts
 */
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXTERNAL_SOURCES } from '../src/lib/trail/entry'
import { TRAIL_FRESHNESS } from '../src/lib/data/trail-freshness'
import { cacheLifetimes } from '../src/test/cache-control'

const PORT = 3311
const BASE = `http://localhost:${PORT}`
const failures: string[] = []
const check = (ok: boolean, message: string) => {
  if (!ok) failures.push(message)
}

// ---- The build output

interface PrerenderManifest {
  routes: Record<string, { initialRevalidateSeconds: number | false }>
  dynamicRoutes: Record<string, unknown>
}
const manifest = JSON.parse(
  readFileSync('.next/prerender-manifest.json', 'utf8')
) as PrerenderManifest

const TRAIL_ROUTE = /^\/(?:tr|en)(?:\/page\/\d+)?$/
for (const route of Object.keys(manifest.routes))
  check(!TRAIL_ROUTE.test(route), `${route} is prerendered`)
for (const route of ['/[locale]', '/[locale]/page/[page]'])
  check(!(route in manifest.dynamicRoutes), `${route} is prerendered on its first request and kept`)

// Revalidation seconds on main: these routes show posts only and keep them.
const KEPT: Record<string, number | false> = {
  '/tr/tag/aws': 120,
  '/en/tag/aws': 120,
  '/tr/archive': 120,
  '/en/archive': 120,
  '/tr/paristen-virginiaya-dynamodb-tasima-gunlugu': 60,
  '/en/paris-to-virginia-dynamodb-migration-log': 60,
  '/tr/about': 300,
  '/tr/privacy': false,
}
for (const [route, seconds] of Object.entries(KEPT)) {
  check(
    manifest.routes[route]?.initialRevalidateSeconds === seconds,
    `${route} is prerendered and revalidated every ${seconds} s (got ${manifest.routes[route]?.initialRevalidateSeconds})`
  )
}

const ENTRY = new RegExp(
  `data-source=\\\\?"(?:${EXTERNAL_SOURCES.join('|')})|"source":"(?:${EXTERNAL_SOURCES.join('|')})"`
)
function prerendered(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return prerendered(path)
    return /\.(?:html|rsc|body)$/.test(entry.name) ? [path] : []
  })
}
const files = prerendered('.next/server/app')
check(files.length > 0, 'the build prerendered nothing: run `next build` first')
for (const file of files)
  check(!ENTRY.test(readFileSync(file, 'utf8')), `${file} holds an external entry`)

// ---- What the server answers

const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--port', String(PORT)],
  {
    env: { ...process.env, BLOG_DATA_SOURCE: 'fixtures', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: 'ignore',
  }
)

async function ready() {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch(`${BASE}/robots.txt`)).ok) return
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`next start did not answer on port ${PORT}`)
}

async function head(path: string, rsc = false) {
  const response = await fetch(`${BASE}${path}`, { headers: rsc ? { RSC: '1' } : {} })
  await response.arrayBuffer()
  return {
    status: response.status,
    cacheControl: response.headers.get('cache-control'),
    isr: response.headers.get('x-nextjs-cache'),
  }
}

// Each route that carries external entries, as a document and as the payload of a navigation.
const PAGES = ['/', '/en', '/sayfa/2', '/sayfa/3', '/en/page/2']
const API = ['/api/trail?locale=tr&page=1', '/api/trail?locale=en&page=2']

// Each route that carries none, with the Cache-Control it answered with on main.
const ISR = (seconds: number) =>
  `s-maxage=${seconds}, stale-while-revalidate=${31_536_000 - seconds}`
const SEO = 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400'
const UNCHANGED: Record<string, string> = {
  '/etiket/aws': ISR(120),
  '/en/tag/aws': ISR(120),
  '/arsiv': ISR(120),
  '/paristen-virginiaya-dynamodb-tasima-gunlugu': ISR(60),
  '/hakkimda': ISR(300),
  '/feed.xml': SEO,
  '/en/feed.json': SEO,
  '/sitemap.xml': SEO,
  '/llms.txt': SEO,
}

const rows: string[][] = []

async function main() {
  await ready()
  for (const path of PAGES) {
    for (const rsc of [false, true]) {
      const { status, cacheControl, isr } = await head(path, rsc)
      const life = cacheLifetimes(cacheControl)
      const name = `${path}${rsc ? ' (RSC)' : ''}`
      rows.push([name, String(status), cacheControl ?? '(none)'])
      check(status === 200, `${name} answers ${status}`)
      check(isr === null, `${name} comes from the page cache (x-nextjs-cache: ${isr})`)
      check(
        life.shared === 0 && life.browser === 0,
        `${name} may be cached: by a CDN ${life.shared ?? '?'} s, by a browser ${life.browser ?? '?'} s`
      )
    }
  }
  for (const path of API) {
    const { status, cacheControl } = await head(path)
    const life = cacheLifetimes(cacheControl)
    rows.push([path, String(status), cacheControl ?? '(none)'])
    check(status === 200, `${path} answers ${status}`)
    check(
      life.shared !== undefined && life.shared <= TRAIL_FRESHNESS.edge,
      `${path}: a CDN may keep it ${life.shared ?? 'for a time it picks'} s, more than ${TRAIL_FRESHNESS.edge} s`
    )
    check(
      life.browser === 0,
      `${path}: a browser may keep it ${life.browser ?? 'for a time it picks'} s`
    )
    check(life.staleOnError === 0, `${path}: a CDN may serve it stale when the server fails`)
  }
  for (const [path, expected] of Object.entries(UNCHANGED)) {
    const { status, cacheControl } = await head(path)
    rows.push([path, String(status), cacheControl ?? '(none)'])
    check(status === 200, `${path} answers ${status}`)
    check(cacheControl === expected, `${path}: Cache-Control "${cacheControl}", was "${expected}"`)
  }
}

main()
  .catch((error: unknown) => failures.push(String(error)))
  .finally(() => {
    server.kill()
    const width = Math.max(0, ...rows.map(([path]) => path!.length))
    for (const [path, status, cacheControl] of rows)
      console.log(`${path!.padEnd(width)}  ${status}  ${cacheControl}`)
    if (failures.length > 0) {
      console.error(`\n✖ ${failures.length} problem(s):\n  ${failures.join('\n  ')}`)
      process.exit(1)
    }
    console.log(
      `\n✔ trail routes are not prerendered and are kept ${TRAIL_FRESHNESS.edge} s at most by a CDN, never stale; other routes cache as before`
    )
  })
