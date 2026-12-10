import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { landscapePng } from '../src/lib/data/fixtures/png'

/*
 * Approving a Bluesky item copies its images to the site, in the admin's browser, through the
 * site's own route and the presigned uploads. With fixtures the route's upstream is a stand-in for
 * Bluesky's image hosts and the bucket is in memory (src/lib/data/fixtures/), so everything else
 * is the real code. Bluesky's hosts never resolve in these tests (see playwright.config.ts). The
 * store lives as long as the dev server: the test syncs the fixture account's newest posts in and
 * deletes them afterwards, and runs again the same way on the same server.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
const REMOTE = /(?:cdn|video)\.bsky\.app/
const GONE = 'bluesky:3m7egoneimg02'

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

/** The inbox's live region, where each change is announced. */
const announced = (page: Page) => page.getByRole('main').getByRole('status').first()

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

/** Brings the fixture account's newest posts in as pending; their ids. */
async function syncNewest(page: Page): Promise<string[]> {
  await page.goto('/admin/sources')
  await page.waitForLoadState('networkidle')
  const bluesky = page.getByRole('region', { name: 'Bluesky' })
  await bluesky.getByRole('button', { name: 'Sync now' }).click()
  await expect(bluesky.getByText(/^Synced: /)).toBeVisible()
  await page.goto('/admin/timeline')
  await page.waitForLoadState('networkidle')
  return page
    .locator('li[data-id^="bluesky:3n"]')
    .evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.id!))
}

/** Deletes a synced item, wherever a failed run left it. */
async function remove(page: Page, id: string) {
  let item: Locator
  try {
    item = await openItem(page, 'PENDING', id)
  } catch {
    item = await openItem(page, 'APPROVED', id)
  }
  await item.getByRole('button', { name: 'Delete…' }).click()
  await item.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
}

/** The entry `/api/trail` serves for `id`, and the trail page it is on. */
async function onTrail(request: APIRequestContext, locale: 'tr' | 'en', id: string) {
  for (let n = 1; ; n++) {
    const data = (await (await request.get(`/api/trail?locale=${locale}&page=${n}`)).json()) as {
      items: { id: string; payload?: Record<string, unknown> }[]
      totalPages: number
    }
    const entry = data.items.find((item) => item.id === id)
    if (entry) return { entry, page: n }
    if (n >= data.totalPages) return null
  }
}

/** Holds each request for a source image back a little, so the progress can be seen. */
async function slowSourceImages(page: Page) {
  await page.route(/\/admin\/timeline\/source-image\?/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800))
    await route.continue()
  })
}

test.describe('copying images on approval', () => {
  test('approve copies the images to the site; the trail shows the copies; delete takes them away', async ({
    page,
    request,
  }) => {
    test.slow()
    const remote: string[] = []
    page.on('request', (r) => {
      if (REMOTE.test(r.url())) remote.push(r.url())
    })
    const synced = await syncNewest(page)
    try {
      const id = await page
        .locator('li[data-id^="bluesky:3n"]', { hasText: 'ne kadar çok şey unutmuşum' })
        .getAttribute('data-id')
      expect(id).not.toBeNull()
      const rkey = id!.slice('bluesky:'.length)
      expect(await onTrail(request, 'tr', id!)).toBeNull()

      // Approve: the avatar and the image are copied first, one at a time, with progress.
      const item = await openItem(page, 'PENDING', id!)
      const approve = item.getByRole('button', { name: 'Approve' })
      await expect(approve).toHaveAccessibleDescription(
        'Approve copies the avatar and image 1 from Bluesky to the site first.'
      )
      await slowSourceImages(page)
      await approve.click()
      const progress = item.getByRole('status')
      await expect(progress).toHaveText('Copying 1 of 2 from Bluesky…')
      await expect(item).toHaveAttribute('aria-busy', 'true')
      expect(await audit(page)).toEqual([])
      await expect(announced(page)).toHaveText(
        /^Approved: Bluesky gönderisi, .+\. It is on the Turkish trail now\. 2 images copied to the site\.$/,
        { timeout: 20_000 }
      )
      await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
      await page.unrouteAll()

      // On the trail, with the copies only: sizes from the copies, names from the site.
      const found = await onTrail(request, 'tr', id!)
      expect(found).not.toBeNull()
      const payload = found!.entry.payload as {
        author: { avatar: string }
        images: { src: string; width: number; height: number }[]
      }
      expect(JSON.stringify(found!.entry)).not.toMatch(REMOTE)
      expect(payload.author.avatar).toMatch(
        /^\/media\/trail\/bluesky\/avatars\/bafkrei[a-z2-7]{52}-128x128\.webp$/
      )
      const [image] = payload.images
      expect(image).toMatchObject({ width: 2000, height: 1333 })
      expect(image!.src).toMatch(
        new RegExp(`^/media/trail/bluesky/2026/${rkey}-bafkrei[a-z2-7]{52}-rs-2000x1333\\.webp$`)
      )
      for (const file of [image!.src, image!.src.replace('.webp', '.w640.webp')])
        expect((await request.get(file)).headers()['content-type']).toBe('image/webp')

      remote.length = 0
      await page.goto(found!.page === 1 ? '/' : `/sayfa/${found!.page}`)
      const card = page.locator(`article[aria-labelledby="card-${id}"]`)
      await card.scrollIntoViewIfNeeded()
      const pictures = card.locator('img')
      await expect(pictures).toHaveCount(2)
      for (const picture of await pictures.all()) {
        await expect(picture).toHaveAttribute('src', /url=%2Fmedia%2Ftrail%2Fbluesky%2F/)
        await expect
          .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBeGreaterThan(0)
      }
      expect(remote).toEqual([])

      // The media library for posts does not list them.
      await page.goto('/admin/media')
      await expect(page.getByText('Drop or choose images')).toBeVisible()
      await expect(page.getByText(/Loading/)).toHaveCount(0)
      await expect(page.locator('li', { hasText: rkey })).toHaveCount(0)
      await expect(page.locator('li', { hasText: '128x128' })).toHaveCount(0)

      // "Copy images" copies without approving: the preview switches to the copies.
      const link = page.locator('li[data-id^="bluesky:3n"]', { hasText: 'example.com' })
      await page.goto('/admin/timeline')
      await page.waitForLoadState('networkidle')
      const linkId = await link.getAttribute('data-id')
      const linkItem = await openItem(page, 'PENDING', linkId!)
      await linkItem.getByRole('button', { name: 'Copy images' }).click()
      await expect(announced(page)).toHaveText(
        /^Copied 2 images to the site: Bluesky gönderisi, .+\.$/
      )
      await expect(linkItem.getByRole('button', { name: 'Copy images' })).toHaveCount(0)
      await expect(linkItem.locator('.bs-media img').first()).toHaveAttribute(
        'src',
        /url=%2Fmedia%2Ftrail%2Fbluesky%2F2026%2F.*-960x504\.webp/
      )
      await expect(linkItem.getByRole('status')).toHaveCount(0)
      await expect(linkItem.getByText('Pending', { exact: true })).toBeVisible()

      // Deleting it deletes its own image, not the avatar other items show.
      const approved = await openItem(page, 'APPROVED', id!)
      await approved.getByRole('button', { name: 'Delete…' }).click()
      await expect(
        approved.getByRole('group', {
          name: /^Delete this item for good\? Its 1 image copied to the site is deleted with it; the avatar stays, other items show it\./,
        })
      ).toBeVisible()
      expect(await audit(page)).toEqual([])
      await approved.getByRole('button', { name: 'Delete', exact: true }).click()
      await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
      synced.splice(synced.indexOf(id!), 1)
      expect((await request.get(image!.src)).status()).toBe(404)
      expect((await request.get(image!.src.replace('.webp', '.w1200.webp'))).status()).toBe(404)
      expect((await request.get(payload.author.avatar)).status()).toBe(200)
      expect(await onTrail(request, 'tr', id!)).toBeNull()
    } finally {
      await page.unrouteAll()
      for (const id of synced) await remove(page, id)
    }
  })

  test('an image Bluesky no longer has keeps the item pending, and says which and why', async ({
    page,
    request,
  }) => {
    const item = await openItem(page, 'PENDING', GONE)
    await item.getByRole('button', { name: 'Approve' }).click()
    const alert = item.getByRole('alert')
    await expect(alert).toContainText('Not approved: not every image could be copied.', {
      timeout: 20_000,
    })
    await expect(alert).toContainText(
      'Image 2: Bluesky no longer has this image; it may have been deleted there.'
    )
    await expect(alert).toContainText(
      /trying again copies only what is still missing|Try again later/
    )
    expect(await audit(page)).toEqual([])

    // Still pending, off the trail, and Approve tries again for what is missing.
    await expect(item.getByText('Pending', { exact: true })).toBeVisible()
    expect(await onTrail(request, 'en', GONE)).toBeNull()
    const reopened = await openItem(page, 'PENDING', GONE)
    const approve = reopened.getByRole('button', { name: 'Approve' })
    await expect(approve).toHaveAccessibleDescription(
      'Approve copies image 2 from Bluesky to the site first.'
    )
    // What was copied shows from the site now; image 2 is still only at Bluesky.
    await expect(reopened.locator('.bs-media img').first()).toHaveAttribute(
      'src',
      /url=%2Fmedia%2Ftrail%2Fbluesky%2F2026%2F3m7egoneimg02-/
    )
    await slowSourceImages(page)
    await approve.click()
    await expect(reopened.getByRole('status')).toHaveText('Copying 1 of 1 from Bluesky…')
    await expect(reopened.getByRole('alert')).toContainText('Image 2: Bluesky no longer has', {
      timeout: 20_000,
    })
    await expect(reopened.getByRole('alert')).toContainText('Try again later, or hide the item.')
  })

  test('post images still upload, with their responsive copies, and can be deleted', async ({
    page,
    request,
  }) => {
    await page.goto('/admin/media')
    await page.waitForLoadState('networkidle')
    await page.locator('input[type="file"]').setInputFiles({
      name: 'e2e-upload.png',
      mimeType: 'image/png',
      buffer: Buffer.from(landscapePng(800, 500, 'e2e-upload')),
    })
    await expect(page.getByText('1 uploaded')).toBeVisible({ timeout: 20_000 })
    const tile = page.locator('li', { hasText: /^e2e-upload-[0-9a-f]{6}-rs-800x500\.webp/ })
    await expect(tile).toHaveCount(1)
    const src = (await tile.locator('img').getAttribute('src'))!
    expect(src).toMatch(/^\/media\/\d{4}\/e2e-upload-[0-9a-f]{6}-rs-800x500\.webp$/)
    await expect
      .poll(() => tile.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBe(800)
    expect((await request.get(src.replace('.webp', '.w640.webp'))).status()).toBe(200)
    await expect(page.locator('li', { hasText: '/trail/' })).toHaveCount(0)

    page.once('dialog', (dialog) => dialog.accept())
    await tile.getByRole('button', { name: 'Delete' }).click()
    await expect(tile).toHaveCount(0)
    expect((await request.get(src)).status()).toBe(404)
  })
})
