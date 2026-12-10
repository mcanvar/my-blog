#!/usr/bin/env tsx
/**
 * What a visitor's browser asks of other sites, on a production build (run by `npm run verify`
 * after its build, with the browser the end-to-end tests use):
 *
 * - the public pages, their scripts and payloads, and the trail API name none of the image hosts
 *   of Bluesky or YouTube, whose images only ever reach a visitor as the site's own copies;
 * - loading them, scrolling the trails to their ends, asks nothing of any other site: not of
 *   YouTube or Google, before any click;
 * - a click on a YouTube card asks for YouTube's player in its privacy-enhanced mode, and for
 *   nothing else (the player's own answer is a stand-in here: nothing leaves the machine);
 * - the Content-Security-Policy lets the page frame that player and nothing more of YouTube.
 *
 *   BLOG_DATA_SOURCE=fixtures npx next build && npx tsx scripts/check-public-requests.ts
 */
import { spawn } from 'node:child_process'
import { chromium, type Page } from '@playwright/test'

const PORT = 3312
const BASE = `http://localhost:${PORT}`
const failures: string[] = []
const check = (ok: boolean, message: string) => {
  if (!ok) failures.push(message)
}

/** The image hosts of the sources, also inside a regular expression or a JSON string. */
const IMAGE_HOSTS = /(?:cdn|video)\.bsky\.app|i\.ytimg\.com|yt3\.(?:ggpht|googleusercontent)\.com/
const names = (text: string) => IMAGE_HOSTS.test(text.replace(/\\/g, ''))
const PLAYER = /^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}\?/
const PAGES = ['/', '/en', '/sayfa/2', '/en/page/2', '/etiket/aws', '/gizlilik']
const API = ['tr', 'en'].map((locale) => `/api/trail?locale=${locale}&page=1`)
const STAND_IN = '<!doctype html><title>Player</title><p>A stand-in for YouTube’s player.</p>'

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

/** Requests to anywhere but the site, and every text the page was answered with. */
function watch(page: Page) {
  const elsewhere: string[] = []
  const texts: Promise<{ url: string; text: string }>[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(BASE) && !url.startsWith('data:')) elsewhere.push(url)
  })
  page.on('response', (response) => {
    const type = response.headers()['content-type'] ?? ''
    if (response.url().startsWith(BASE) && /html|javascript|json|text\/x-component|css/.test(type))
      texts.push(
        response
          .text()
          .then((text) => ({ url: response.url(), text }))
          .catch(() => ({ url: response.url(), text: '' }))
      )
  })
  return { elsewhere, texts: () => Promise.all(texts) }
}

let players = 0

/** Until the network has been quiet a moment, or ten seconds at most. */
const settle = (page: Page) =>
  page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined)

async function main() {
  await ready()
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    // Nothing reaches another site: anything that would is recorded and refused here.
    await context.route(
      (url) => !url.href.startsWith(BASE) && !url.href.startsWith('data:'),
      (route) => {
        if (PLAYER.test(route.request().url())) {
          players += 1
          return route.fulfill({ status: 200, contentType: 'text/html', body: STAND_IN })
        }
        return route.abort('blockedbyclient')
      }
    )
    const page = await context.newPage()

    for (const path of PAGES) {
      const seen = watch(page)
      const response = await page.goto(`${BASE}${path}`)
      await settle(page)
      check(response?.status() === 200, `${path} answers ${response?.status()}`)
      const csp = response?.headers()['content-security-policy'] ?? ''
      const frames = /frame-src ([^;]*)/.exec(csp)?.[1]?.split(' ') ?? []
      check(
        frames.includes('https://www.youtube-nocookie.com/embed/') &&
          !frames.some((source) => /youtube\.com|\*/.test(source)),
        `${path}: frame-src is "${frames.join(' ')}"`
      )
      // Scrolled to its end, a trail loads its later pages.
      const track = page.locator('.trail-track')
      if ((await track.count()) > 0) {
        for (let width = -1, i = 0; i < 30; i++) {
          const now = await track.evaluate((el) => {
            el.scrollTo({ left: el.scrollWidth })
            return el.scrollWidth
          })
          await page.waitForTimeout(400)
          await settle(page)
          if (now === width) break
          width = now
        }
      }
      check(
        seen.elsewhere.length === 0,
        `${path} asked other sites for ${seen.elsewhere.join(', ')}`
      )
      const images = await page
        .locator('img')
        .evaluateAll((all: HTMLImageElement[]) => all.map((img) => `${img.src} ${img.srcset}`))
      check(!images.some(names), `${path} shows an image from a source's own host`)
      for (const { url, text } of await seen.texts())
        check(!names(text), `${path}: ${url} names a source's image host`)
      page.removeAllListeners('request')
      page.removeAllListeners('response')
    }

    for (const path of API) {
      const text = await (await fetch(`${BASE}${path}`)).text()
      check(text.includes('"source":"youtube"'), `${path} has no YouTube entry to check`)
      check(!names(text), `${path} names a source's image host`)
    }

    // A click on a video asks for its player, and for nothing else of anyone.
    const seen = watch(page)
    await page.goto(`${BASE}/`)
    await settle(page)
    const card = page.locator('article[data-source="youtube"]').first()
    await card.scrollIntoViewIfNeeded()
    check(seen.elsewhere.length === 0, `/ asked other sites before a click: ${seen.elsewhere}`)
    await card.locator('button.ext-card-action').click()
    await page.locator('iframe').first().waitFor()
    await settle(page)
    check(players === 1, `a click asked for YouTube's player ${players} times`)
    check(
      seen.elsewhere.length === 1 && PLAYER.test(seen.elsewhere[0]!),
      `a click asked other sites for ${seen.elsewhere.join(', ')}`
    )
  } finally {
    await browser.close()
  }
}

main()
  .catch((error: unknown) => failures.push(String(error)))
  .finally(() => {
    server.kill()
    if (failures.length > 0) {
      console.error(`✖ ${failures.length} problem(s):\n  ${failures.join('\n  ')}`)
      process.exit(1)
    }
    console.log(
      `✔ ${PAGES.length} public pages and the trail API name no source's image host and ask nothing of other sites; a click on a YouTube card asks for its player only`
    )
  })
