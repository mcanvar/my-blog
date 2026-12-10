import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test'
import { openGalleryWith } from './gallery'

/*
 * Pending Bluesky items point at Bluesky's own images until they are copied to the site. The
 * admin previews them from there; nothing a visitor gets may ever name or load one. Bluesky's
 * hosts never resolve in these tests (see playwright.config.ts).
 */

const REMOTE_URL = /^https:\/\/(?:cdn|video)\.bsky\.app\//
/** Bluesky's and YouTube's image hosts, also inside a regular expression or a JSON string. */
const mentionsRemote = (text: string) =>
  /(?:cdn|video)\.bsky\.app|i\.ytimg\.com|yt3\.(?:ggpht|googleusercontent)\.com/.test(
    text.replace(/\\/g, '')
  )
/** Anything of YouTube or Google: a visitor's browser asks nothing of them before a click. */
const YOUTUBE_OR_GOOGLE =
  /^https:\/\/(?:[a-z0-9-]+\.)*(?:youtube|youtube-nocookie|ytimg|ggpht|googleusercontent|googlevideo|google|gstatic|doubleclick)\.com\//
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)
const VIDEO = 'bluesky:3m7tvideotxt2'
const COPIED = 'bluesky:3m7tcopied002'

/** Every page `/api/trail` serves for one trail, as text. */
async function trailApi(request: APIRequestContext, locale: 'tr' | 'en') {
  const bodies: string[] = []
  for (let n = 1; ; n++) {
    const response = await request.get(`/api/trail?locale=${locale}&page=${n}`)
    const body = await response.text()
    bodies.push(body)
    if (n >= (JSON.parse(body) as { totalPages: number }).totalPages) return bodies
  }
}

/** Opens the page of the inbox tab that lists the item. */
async function openItem(page: Page, status: string, id: string) {
  for (let n = 1; ; n++) {
    await page.goto(`/admin/timeline?status=${status}&page=${n}`)
    // Typing before the page hydrates is lost; wait until its scripts have run.
    await page.waitForLoadState('networkidle')
    const item = page.locator(`li[data-id="${id}"]`)
    if ((await item.count()) > 0) return item
    if ((await page.getByRole('link', { name: 'Next' }).count()) === 0) break
  }
  throw new Error(`${id} is not listed as ${status}`)
}

/** Everything a visitor's browser gets for a public page: what it asks for, and every answer. */
async function visit(page: Page, path: string) {
  const requested: string[] = []
  const answers: Promise<string>[] = []
  const inFlight = new Set<Request>()
  page.on('request', (request) => {
    requested.push(request.url())
    inFlight.add(request)
  })
  page.on('requestfinished', (request) => inFlight.delete(request))
  page.on('requestfailed', (request) => inFlight.delete(request))
  page.on('response', (response) => {
    const type = response.headers()['content-type'] ?? ''
    if (/html|javascript|json|text\/x-component/.test(type))
      answers.push(response.text().catch(() => ''))
  })
  /** Until nothing has been loading for a moment (a second networkidle would not wait). */
  const settled = () =>
    expect
      .poll(
        async () => {
          await page.waitForTimeout(500)
          return inFlight.size
        },
        { timeout: 60_000 }
      )
      .toBe(0)
  await page.goto(path)
  await settled()
  // Scrolling the trail loads its later pages.
  const track = page.locator('.trail-track')
  if ((await track.count()) > 0) {
    await track.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
    await settled()
  }
  const images = await page
    .locator('img')
    .evaluateAll((all) =>
      all.map((img) => `${img.getAttribute('src')} ${img.getAttribute('srcset') ?? ''}`)
    )
  for (const event of ['request', 'requestfinished', 'requestfailed', 'response'] as const)
    page.removeAllListeners(event)
  return { requested, answers: await Promise.all(answers), images }
}

test.describe('Bluesky images not copied yet', () => {
  test('no public page, trail API answer or script names one or loads one, nor any of YouTube’s', async ({
    page,
    request,
  }) => {
    test.slow()
    for (const path of ['/', '/en', '/sayfa/2', '/en/page/2', '/etiket/aws']) {
      const { requested, answers, images } = await visit(page, path)
      expect(
        requested.filter((url) => REMOTE_URL.test(url) || YOUTUBE_OR_GOOGLE.test(url)),
        path
      ).toEqual([])
      expect(images.filter(mentionsRemote), path).toEqual([])
      expect(answers.length, path).toBeGreaterThan(1)
      for (const answer of answers) expect(mentionsRemote(answer), path).toBe(false)
    }
    for (const locale of ['tr', 'en'] as const) {
      for (const body of await trailApi(request, locale)) expect(mentionsRemote(body)).toBe(false)
    }
  })

  test('the inbox previews them from Bluesky, sending no referrer', async ({ page, context }) => {
    // No cookie goes along either: admin pages are `Cross-Origin-Embedder-Policy: credentialless`
    // (checked below). Playwright reports a cookie on a request it answers itself whatever the
    // browser would send, so the cookie itself cannot be checked here.
    const seen: { url: string; headers: Record<string, string> }[] = []
    await context.route(REMOTE_URL, async (route) => {
      seen.push({ url: route.request().url(), headers: await route.request().allHeaders() })
      await route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
    })

    const item = await openItem(page, 'PENDING', VIDEO)
    const still = item.getByRole('img', { name: /^Video: Deniz kıyısındaki yolda/ })
    await expect(still).toBeVisible()
    await expect.poll(() => still.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)
    expect(seen.map((r) => new URL(r.url).host).sort()).toEqual(
      expect.arrayContaining(['cdn.bsky.app', 'video.bsky.app'])
    )
    for (const { url, headers } of seen) expect(headers.referer, url).toBeUndefined()
    const policies = await item
      .locator('img')
      .evaluateAll((all: HTMLImageElement[]) =>
        all
          .filter((img) => /bsky\.app/.test(img.getAttribute('src') ?? ''))
          .map((img) => img.referrerPolicy)
      )
    expect(policies.length).toBeGreaterThan(1)
    expect(new Set(policies)).toEqual(new Set(['no-referrer']))

    // Approving copies them to the site first, and says so.
    const approve = item.getByRole('button', { name: 'Approve' })
    await expect(approve).toBeEnabled()
    await expect(approve).not.toHaveAttribute('aria-disabled', 'true')
    await expect(approve).toHaveAccessibleDescription(
      "Approve copies the avatar and the video's still frame from Bluesky to the site first."
    )
  })

  test('an image that cannot be loaded leaves a note in its box, at the same size', async ({
    page,
    context,
  }) => {
    const media = async () => {
      const item = await openItem(page, 'PENDING', VIDEO)
      return item.locator('figure article .bs-media')
    }
    await context.route(REMOTE_URL, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
    )
    const loaded = await media()
    await expect(loaded.getByRole('img', { name: /^Video: / })).toBeVisible()
    const size = await loaded.boundingBox()

    // Gone at Bluesky: the request fails after the page has hydrated.
    await context.unrouteAll()
    await context.route(REMOTE_URL, (route) => route.fulfill({ status: 404, body: '' }))
    const missing = await media()
    const note = missing.getByRole('img', { name: /^Video: .*\. Could not load from Bluesky\.$/ })
    await expect(note).toBeVisible()
    await expect(note).toHaveText('Could not load from Bluesky')
    await expect(missing.locator('img')).toHaveCount(0)
    expect(await missing.boundingBox()).toEqual(size)
  })

  test('the note also replaces an image that fails after the page is running, or before', async ({
    page,
    context,
  }) => {
    const note = (item: Locator) =>
      item.locator('figure article .bs-media').getByRole('img', { name: /Could not load/ })
    // After: Bluesky answers only once the page has hydrated.
    await context.route(REMOTE_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      await route.fulfill({ status: 404, body: '' }).catch(() => {})
    })
    await expect(note(await openItem(page, 'PENDING', VIDEO))).toBeVisible({ timeout: 10_000 })

    // Before: the images fail while the page's scripts are held back.
    await context.unrouteAll({ behavior: 'ignoreErrors' })
    await context.route(REMOTE_URL, (route) => route.fulfill({ status: 404, body: '' }))
    await page.route('**/_next/static/chunks/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      await route.continue()
    })
    await expect(note(await openItem(page, 'PENDING', VIDEO))).toBeVisible({ timeout: 15_000 })
  })

  test('with Bluesky out of reach, the inbox and the gallery still work', async ({ page }) => {
    const failed: string[] = []
    const errors: Error[] = []
    page.on('requestfailed', (request) => {
      if (REMOTE_URL.test(request.url())) failed.push(request.url())
    })
    page.on('pageerror', (error) => errors.push(error))

    const gallery = await openGalleryWith(page, 'source=bluesky&locale=tr', (p) =>
      p.locator(`section:has(code:text-is("${VIDEO}"))`)
    )
    await expect(gallery.locator('article[data-source="bluesky"]')).toHaveCount(4)
    // No broken-image icons: every image that could not load left its note.
    await expect(gallery.getByText('Could not load from Bluesky').first()).toBeVisible()
    expect(
      await page
        .locator('img')
        .evaluateAll(
          (all: HTMLImageElement[]) =>
            all.filter((img) => img.complete && img.naturalWidth === 0 && img.offsetParent).length
        )
    ).toBe(0)

    const item = await openItem(page, 'PENDING', VIDEO)
    await item.getByRole('radio', { name: '2×1' }).check()
    await expect(item.locator('figure article[data-size="2x1"]')).toBeVisible()
    await item.getByRole('radio', { name: 'Dark' }).check()
    await expect(item.locator('[data-theme="dark"] article')).toBeVisible()
    await item.getByRole('button', { name: 'Discard changes' }).click()

    expect(failed.length).toBeGreaterThan(0)
    expect(errors).toEqual([])
  })

  test('an item with every image copied is approved, and shown with the copies only', async ({
    page,
    request,
  }) => {
    const item = await openItem(page, 'PENDING', COPIED)
    await item.getByRole('button', { name: 'Approve' }).click()
    await expect(page.getByRole('main').getByRole('status')).toContainText('Approved:')

    // A visitor, in a page of their own: the inbox goes on loading previews from Bluesky.
    const visitor = await page.context().newPage()
    const remote: string[] = []
    visitor.on('request', (r) => {
      if (REMOTE_URL.test(r.url())) remote.push(r.url())
    })
    try {
      const bodies = await trailApi(request, 'tr')
      expect(bodies.some((body) => body.includes(COPIED))).toBe(true)
      for (const body of bodies) expect(mentionsRemote(body)).toBe(false)
      const n = bodies.findIndex((body) => body.includes(COPIED)) + 1
      await visitor.goto(n === 1 ? '/' : `/sayfa/${n}`)
      const card = visitor.locator(`article[aria-labelledby="card-${COPIED}"]`)
      await expect(card).toBeAttached()
      const sources = await card
        .locator('img')
        .evaluateAll((all) => all.map((img) => img.getAttribute('src') ?? ''))
      expect(sources).toHaveLength(3)
      for (const src of sources) expect(src).toMatch(/^data:image\//)
      expect(remote).toEqual([])
    } finally {
      await visitor.close()
      const approved = await openItem(page, 'APPROVED', COPIED)
      await approved.getByRole('button', { name: 'Back to pending' }).click()
      await expect(page.locator(`li[data-id="${COPIED}"]`)).toHaveCount(0)
    }
  })

  test('admin pages load images from elsewhere without cookies; public pages do not change', async ({
    request,
  }) => {
    const admin = (await request.get('/admin/timeline')).headers()
    expect(admin['cross-origin-embedder-policy']).toBe('credentialless')
    for (const path of ['/', '/en', '/api/trail?locale=tr&page=1']) {
      const headers = (await request.get(path)).headers()
      expect(headers['cross-origin-embedder-policy'], path).toBeUndefined()
    }
  })
})

test.describe('the Bluesky video card', () => {
  test('is on the Turkish trail with its still from the site', async ({ page }) => {
    await page.goto('/')
    const card = page.locator('article[aria-labelledby="card-bluesky:3m4tvideoride"]')
    await expect(card).toBeVisible()
    await expect(card.getByRole('link')).toHaveCount(1)
    await expect(card.getByRole('link')).toHaveAccessibleName(/^Bluesky videosu, /)
    const still = card.getByRole('img', { name: /^Video: Gün batımında sahil yolu/ })
    await expect(still).toHaveAttribute('src', /^data:image\//)
    await expect(card.locator('[aria-hidden="true"]:has(svg path[d^="M7 4.8"])')).toHaveCount(1)
  })

  test('is one link named as a video, its still named by its alt text, its play mark hidden', async ({
    page,
    context,
  }) => {
    await context.route(REMOTE_URL, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
    )
    for (const [locale, id, link, still] of [
      ['tr', VIDEO, /^Bluesky videosu, /, /^Video: Deniz kıyısındaki yolda/],
      ['en', 'bluesky:3m7evideonot2', /^Bluesky video, /, /^Video$/],
    ] as const) {
      const cards = await openGalleryWith(page, `source=bluesky&locale=${locale}`, (p) =>
        p.locator(`section:has(code:text-is("${id}")) article[data-source="bluesky"]`)
      )
      await expect(cards).toHaveCount(4)
      for (const card of await cards.all()) {
        await expect(card.getByRole('link')).toHaveCount(1)
        await expect(card.getByRole('link')).toHaveAccessibleName(link)
        await expect(card.getByRole('img', { name: still })).toHaveCount(1)
        await expect(card.locator('[aria-hidden="true"]:has(svg path[d^="M7 4.8"])')).toHaveCount(1)
      }
    }
  })
})
