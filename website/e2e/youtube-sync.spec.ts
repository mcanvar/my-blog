import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'

/*
 * YouTube from connecting the channel to the trail, against the fixture store (fixtures +
 * `next dev` only): the sync function's lookup and "Sync now" run the real code against an
 * invented channel (src/lib/data/fixtures/youtube-api.ts), the copies come from a stand-in for
 * YouTube's image hosts through the site's own route, and the bucket is in memory. Nothing reaches
 * YouTube: its hosts never resolve in these tests (see playwright.config.ts). The store lives as
 * long as the dev server, so the test deletes what it synced and runs again the same way.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
const REMOTE = /(?:i\.ytimg|yt3\.ggpht|yt3\.googleusercontent)\.com/
const PLAYER = /^https:\/\/www\.youtube-nocookie\.com\//
const NO_KEY = 'The site has no YouTube API key yet.'
const SHORT = 'youtube:fxShortTr01' // Turkish
const VIDEO = 'youtube:fxVideoEn01' // English
const NO_FRAME = 'youtube:fxShortNoFr' // English, YouTube has no frame for it
const AVATAR = '/media/trail/youtube/avatars/fixturechannelavatar00-128x128.webp'

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

const announced = (page: Page) => page.getByRole('main').getByRole('status').first()
const keyIs = (request: APIRequestContext, state: 'set' | 'unset') =>
  request.post(`/admin/fixture-secrets?youtube=${state}`)

async function openItem(page: Page, status: string, id: string): Promise<Locator> {
  for (let n = 1; ; n++) {
    await page.goto(`/admin/timeline?status=${status}&page=${n}`)
    await page.waitForLoadState('networkidle')
    const item = page.locator(`li[data-id="${id}"]`)
    if ((await item.count()) > 0) return item
    if ((await page.getByRole('link', { name: 'Next' }).count()) === 0) break
  }
  throw new Error(`${id} is not listed as ${status}`)
}

/** The entry `/api/trail` serves for `id`, and the trail page it is on. */
async function onTrail(request: APIRequestContext, locale: 'tr' | 'en', id: string) {
  for (let n = 1; ; n++) {
    const data = (await (await request.get(`/api/trail?locale=${locale}&page=${n}`)).json()) as {
      items: { id: string; href: string; payload?: Record<string, unknown> }[]
      totalPages: number
    }
    const entry = data.items.find((item) => item.id === id)
    if (entry) return { entry, page: n }
    if (n >= data.totalPages) return null
  }
}

async function sourcesPage(page: Page) {
  await page.goto('/admin/sources')
  await page.waitForLoadState('networkidle')
  return page.getByRole('region', { name: 'YouTube' })
}

/** Deletes every item the sync brought in, wherever the test left it. */
async function removeSynced(page: Page) {
  for (const status of ['PENDING', 'APPROVED', 'HIDDEN']) {
    for (;;) {
      await page.goto(`/admin/timeline?status=${status}`)
      await page.waitForLoadState('networkidle')
      let found: Locator | null = null
      for (let n = 1; !found; n++) {
        const items = page.locator('li[data-id^="youtube:fx"]')
        if ((await items.count()) > 0) found = items.first()
        else if ((await page.getByRole('link', { name: 'Next' }).count()) === 0) break
        else {
          await page.goto(`/admin/timeline?status=${status}&page=${n + 1}`)
          await page.waitForLoadState('networkidle')
        }
      }
      if (!found) break
      const id = await found.getAttribute('data-id')
      await found.getByRole('button', { name: 'Delete…' }).click()
      await found.getByRole('button', { name: 'Delete', exact: true }).click()
      await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
    }
  }
}

test.describe('YouTube end to end', () => {
  test('connect the channel, sync, approve a Short and a video, play them, correct a kind, delete one', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'admin is desktop-first')
    test.slow()
    // What a run that failed on this server left behind.
    await removeSynced(page)
    try {
      // ---- Before the key is set: the lookup and the sync say so, and what to do.
      await keyIs(request, 'unset')
      let youtube = await sourcesPage(page)
      const channel = youtube.getByLabel('Channel address, handle or id')
      await channel.fill('https://www.youtube.com/@mcanvar')
      await youtube.getByRole('button', { name: 'Look up' }).click()
      await expect(youtube.getByText(NO_KEY, { exact: false }).first()).toBeVisible()
      await expect(youtube.getByText('To set the key:')).toBeVisible()
      await expect(youtube.getByRole('button', { name: 'Save' })).toBeDisabled()
      expect(await audit(page)).toEqual([])
      await keyIs(request, 'set')

      // ---- Connect: the channel as YouTube (here: the fixtures) says it is.
      await youtube.getByRole('button', { name: 'Look up' }).click()
      await expect(channel).toHaveValue('@mcanvar')
      await expect(youtube.getByText('Mevlüt Canvar')).toBeVisible()
      await expect(youtube.getByText('UCfixturechannelmcanvar1')).toBeVisible()
      await youtube.getByLabel('Cut-off (UTC)').fill('2026-11-01T00:00')
      await youtube.getByLabel('Default language').selectOption('tr')
      const save = youtube.getByRole('button', { name: 'Save' })
      if (await save.isEnabled()) {
        await save.click()
        await expect(save).toHaveAccessibleDescription('Saved.')
      }
      await page.reload()
      youtube = page.getByRole('region', { name: 'YouTube' })
      await expect(youtube.getByText('On', { exact: true })).toBeVisible()

      // ---- Sync now without a key: nothing comes in, and the page says why.
      await keyIs(request, 'unset')
      await youtube.getByRole('button', { name: 'Sync now' }).click()
      await expect(youtube.getByRole('status').filter({ hasText: NO_KEY })).toBeVisible()
      await page.reload()
      youtube = page.getByRole('region', { name: 'YouTube' })
      await expect(youtube.getByText(`Last error: ${NO_KEY}`, { exact: false })).toBeVisible()
      await keyIs(request, 'set')

      // ---- Sync now: six of the channel's uploads arrive pending, with what it cost.
      await youtube.getByRole('button', { name: 'Sync now' }).click()
      const status = youtube.getByText(/^Synced: /)
      await expect(status).toHaveText(
        'Synced: 6 new, 0 updated, 0 unchanged. 4 units of the API key’s daily quota used (10,000 a day).'
      )
      await page.reload()
      youtube = page.getByRole('region', { name: 'YouTube' })
      const lastRun = youtube.getByRole('heading', { name: 'Last run' }).locator('..')
      await expect(lastRun.getByText('· Sync now · 1 page read')).toBeVisible()
      await expect(lastRun).toContainText(
        'Left out: 1 upload YouTube no longer gives (private or deleted), 1 scheduled stream or premiere, 1 video made for kids, 3 videos from before the cut-off.'
      )
      await expect(youtube.getByText(/^Last error:/)).toHaveCount(0)
      expect(await audit(page)).toEqual([])

      // ---- Approve a Short: the avatar and its frame are copied first.
      const remote: string[] = []
      page.on('request', (r) => {
        if (REMOTE.test(r.url()) && !r.url().includes('/admin/')) remote.push(r.url())
      })
      let item = await openItem(page, 'PENDING', SHORT)
      await expect(item.getByRole('radiogroup', { name: 'Kind' })).toBeVisible()
      const approve = item.getByRole('button', { name: 'Approve' })
      await expect(approve).toHaveAccessibleDescription(
        "Approve copies the avatar and the Short's frame from YouTube to the site first."
      )
      await page.route(/\/admin\/timeline\/source-image\?/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 600))
        await route.continue()
      })
      await approve.click()
      await expect(item.getByRole('status')).toHaveText('Copying 1 of 2 from YouTube…')
      expect(await audit(page)).toEqual([])
      await expect(announced(page)).toHaveText(
        /^Approved: .+\. It is on the Turkish trail now\. 2 images copied to the site\.$/,
        { timeout: 20_000 }
      )
      await page.unrouteAll()
      const short = await onTrail(request, 'tr', SHORT)
      expect(short).not.toBeNull()
      expect(JSON.stringify(short!.entry)).not.toMatch(REMOTE)
      expect(short!.entry.payload).toMatchObject({
        kind: 'short',
        frame: {
          src: '/media/trail/youtube/2026/fxShortTr01-frame-rs-720x1280.webp',
          width: 720,
          height: 1280,
        },
        channel: { avatar: AVATAR },
      })

      // ---- Approve a video: its thumbnail is copied; the avatar is on the site already.
      item = await openItem(page, 'PENDING', VIDEO)
      await item.getByRole('button', { name: 'Approve' }).click()
      await expect(announced(page)).toHaveText(
        /^Approved: .+\. It is on the English trail now\. 2 images copied to the site\.$/,
        { timeout: 20_000 }
      )
      const video = await onTrail(request, 'en', VIDEO)
      expect(video!.entry.payload).toMatchObject({
        kind: 'video',
        thumbnail: {
          src: '/media/trail/youtube/2026/fxVideoEn01-thumbnail-rs-1280x720.webp',
          width: 1280,
          height: 720,
        },
        channel: { avatar: AVATAR },
      })
      const thumbnail = (video!.entry.payload as { thumbnail: { src: string } }).thumbnail.src
      for (const file of [thumbnail, thumbnail.replace('.webp', '.w640.webp'), AVATAR])
        expect((await request.get(file)).headers()['content-type']).toBe('image/webp')

      // ---- A Short YouTube has no frame for: the middle of its thumbnail, in 9:16.
      item = await openItem(page, 'PENDING', NO_FRAME)
      await item.getByRole('button', { name: 'Approve' }).click()
      await expect(announced(page)).toHaveText(/^Approved: .+ 2 images copied to the site\.$/, {
        timeout: 20_000,
      })
      const noFrame = await onTrail(request, 'en', NO_FRAME)
      expect(noFrame!.entry.payload).toMatchObject({
        frame: { src: '/media/trail/youtube/2026/fxShortNoFr-frame-rs-405x720.webp', width: 405, height: 720 },
      })

      // ---- Both play on their trails, from the site's copies until the click.
      await page.route(PLAYER, (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Player</title>' })
      )
      for (const [path, id, found] of [
        [short!.page === 1 ? '/' : `/sayfa/${short!.page}`, SHORT, 'fxShortTr01'],
        [video!.page === 1 ? '/en' : `/en/page/${video!.page}`, VIDEO, 'fxVideoEn01'],
      ] as const) {
        remote.length = 0
        await page.goto(path)
        const card = page.locator(`article[aria-labelledby="card-${id}"]`)
        await expect(async () => {
          if ((await card.count()) === 0)
            await page.locator('.trail-track').evaluate((el) => el.scrollBy({ left: el.clientWidth }))
          await expect(card).toBeAttached({ timeout: 1000 })
        }).toPass({ timeout: 30_000 })
        await card.scrollIntoViewIfNeeded()
        await expect
          .poll(() => card.locator('img').first().evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBeGreaterThan(0)
        await expect(card.locator('img').first()).toHaveAttribute('src', /url=%2Fmedia%2Ftrail%2Fyoutube%2F/)
        await card.getByRole('button', { name: /YouTube/ }).first().click()
        await expect(card.locator('iframe')).toHaveAttribute(
          'src',
          new RegExp(`^https://www\\.youtube-nocookie\\.com/embed/${found}\\?`)
        )
        expect(remote).toEqual([])
      }
      await page.unrouteAll()

      // ---- Correct a kind: the approved Short is a video. Save copies its thumbnail first.
      item = await openItem(page, 'APPROVED', SHORT)
      await item.getByRole('radiogroup', { name: 'Kind' }).getByRole('radio', { name: 'Video' }).check()
      await expect(item.locator('figure .yt-frame')).toHaveCount(0)
      const saveChange = item.getByRole('button', { name: 'Save changes' })
      await expect(saveChange).toHaveAccessibleDescription(
        "Save copies the video's thumbnail from YouTube to the site first."
      )
      expect(await audit(page)).toEqual([])
      await saveChange.click()
      await expect(announced(page)).toHaveText(/^Saved: .+\. 1 image copied to the site\.$/, {
        timeout: 20_000,
      })
      const corrected = await onTrail(request, 'tr', SHORT)
      expect(corrected!.entry).toMatchObject({
        href: 'https://www.youtube.com/watch?v=fxShortTr01',
        payload: {
          kind: 'video',
          frame: null,
          thumbnail: { src: '/media/trail/youtube/2026/fxShortTr01-thumbnail-rs-1280x720.webp' },
        },
      })
      // A later sync keeps his answer.
      youtube = await sourcesPage(page)
      await youtube.getByRole('button', { name: 'Sync now' }).click()
      await expect(youtube.getByText(/^Synced: /)).toHaveText(/^Synced: 0 new, 0 updated, 6 unchanged\./)
      expect((await onTrail(request, 'tr', SHORT))!.entry.payload).toMatchObject({ kind: 'video' })

      // ---- Delete the video: its own copies go with it, the channel's avatar stays.
      item = await openItem(page, 'APPROVED', VIDEO)
      await item.getByRole('button', { name: 'Delete…' }).click()
      await expect(
        item.getByRole('group', {
          name: /^Delete this item for good\? Its 1 image copied to the site is deleted with it; the avatar stays, other items show it\./,
        })
      ).toBeVisible()
      await item.getByRole('button', { name: 'Delete', exact: true }).click()
      await expect(page.locator(`li[data-id="${VIDEO}"]`)).toHaveCount(0)
      for (const file of [thumbnail, thumbnail.replace('.webp', '.w640.webp')])
        expect((await request.get(file)).status()).toBe(404)
      expect((await request.get(AVATAR)).status()).toBe(200)
      expect(await onTrail(request, 'en', VIDEO)).toBeNull()
    } finally {
      await page.unrouteAll()
      await keyIs(request, 'set')
      await removeSynced(page)
    }
  })
})
