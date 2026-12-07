import { expect, test, type Locator, type Page } from '@playwright/test'

const SOURCES = ['bluesky', 'youtube', 'google-photos', 'google-maps']

/** Scrolls the trail to its end until every page has loaded. */
async function loadWholeTrail(page: Page, track: Locator, endText: string) {
  await expect(async () => {
    await track.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
    await expect(page.getByText(endText)).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
}

/** Cells of each packed chapter's grid that are not covered exactly once, read from the layout. */
function packingProblems(page: Page) {
  return page.locator('.chapter[data-layout="packed"]').evaluateAll((chapters) =>
    chapters.flatMap((chapter, n) => {
      const style = getComputedStyle(chapter)
      const columns = Number(style.getPropertyValue('--cols'))
      const gap = parseFloat(style.columnGap)
      const box = chapter.getBoundingClientRect()
      const columnStep = (box.width + gap) / columns
      const rowStep = (box.height + gap) / 2
      const counts = new Map<string, number>()
      for (const card of chapter.children) {
        const r = card.getBoundingClientRect()
        const [c0, c1] = [r.left - box.left, r.right - box.left + gap].map((x) =>
          Math.round(x / columnStep)
        )
        const [r0, r1] = [r.top - box.top, r.bottom - box.top + gap].map((y) =>
          Math.round(y / rowStep)
        )
        for (let c = c0!; c < c1!; c++)
          for (let row = r0!; row < r1!; row++)
            counts.set(`${c}:${row}`, (counts.get(`${c}:${row}`) ?? 0) + 1)
      }
      const problems: string[] = []
      for (let c = 0; c < columns; c++)
        for (let row = 0; row < 2; row++)
          if (counts.get(`${c}:${row}`) !== 1)
            problems.push(
              `chapter ${n} cell ${c}:${row} covered ${counts.get(`${c}:${row}`) ?? 0}x`
            )
      return problems
    })
  )
}

test.describe('public site', () => {
  test('home is a horizontal trail that loads more posts', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle(/Mevlüt Canvar/)
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr-TR')

    const feed = page.getByRole('feed')
    const track = page.getByRole('region', { name: 'Yazılar' })
    await expect(feed).toBeVisible()
    await expect(feed.locator('article')).toHaveCount(10)

    // The track scrolls sideways, not the page.
    const scroll = await track.evaluate((el) => ({ width: el.scrollWidth, client: el.clientWidth }))
    expect(scroll.width).toBeGreaterThan(scroll.client)

    // Reaching the right edge loads the next page, until the trail ends.
    await track.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
    await expect.poll(() => feed.locator('article').count()).toBeGreaterThan(10)
    await loadWholeTrail(page, track, 'Patikanın başına geldin.')
  })

  test('the fixture trail mixes posts with approved entries from every source', async ({
    page,
  }, testInfo) => {
    for (const [path, region, end] of [
      ['/', 'Yazılar', 'Patikanın başına geldin.'],
      ['/en', 'Posts', 'You reached the trailhead.'],
    ] as const) {
      await page.goto(path)
      const feed = page.getByRole('feed')
      const track = page.getByRole('region', { name: region })
      await loadWholeTrail(page, track, end)

      const articles = feed.locator('article')
      const total = Number(await articles.first().getAttribute('aria-setsize'))
      await expect(articles).toHaveCount(total)
      await expect(page.getByText(new RegExp(`(Durak|Stop) \\d+ / ${total}$`))).toBeVisible()
      for (const source of SOURCES) {
        await expect(feed.locator(`article[data-source="${source}"]`).first()).toBeAttached()
      }
      await expect(
        feed.locator('article:not([data-source]), article[data-source="post"]').first()
      ).toBeAttached()

      const stones = await page
        .locator('[data-year-stone]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-year-stone')))
      expect(stones).toEqual(['2026', '2025', '2024', '2022'])
      await expect(page.locator('[data-year-stone="2022"] small')).toHaveText(/^1 (yazı|posts)$/)
      await expect(page.locator('[data-year-stone="2024"] small')).toHaveText(/^\d+ (durak|stops)$/)

      if (testInfo.project.name === 'desktop') {
        expect(await page.locator('.chapter[data-layout="packed"]').count()).toBeGreaterThan(2)
        expect(await packingProblems(page)).toEqual([])
      } else {
        // A phone shows one card per screen, all in one row.
        const boxes = await articles.evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect()).map((r) => ({ top: r.top, width: r.width }))
        )
        const viewport = page.viewportSize()!.width
        for (const box of boxes) {
          expect(box.top).toBeCloseTo(boxes[0]!.top, 0)
          expect(box.width).toBeGreaterThan(viewport * 0.6)
          expect(box.width).toBeLessThanOrEqual(viewport * 0.8)
        }
      }
    }
  })

  test('pending and hidden entries never reach a trail', async ({ page, request }) => {
    for (const locale of ['tr', 'en']) {
      const ids: string[] = []
      for (let n = 1; ; n++) {
        const response = await request.get(`/api/trail?locale=${locale}&page=${n}`)
        const data = (await response.json()) as { items: { id: string }[]; totalPages: number }
        ids.push(...data.items.map((item) => item.id))
        if (n >= data.totalPages) break
      }
      expect(ids.some((id) => id.startsWith('google-photos:'))).toBe(true)
      expect(ids).not.toContain('bluesky:3m5cpendingx2')
      expect(ids).not.toContain('youtube:Zq1hiddenAa')
    }
    for (const path of ['/', '/sayfa/2', '/sayfa/3', '/en', '/en/page/2']) {
      await page.goto(path)
      await expect(page.getByRole('feed').locator('article').first()).toBeVisible()
      await expect(page.getByText(/Onay bekleyen gönderi|Hidden Short/)).toHaveCount(0)
    }
  })

  test('a year on the scrubber loads the trail up to it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the year buttons are hidden on phones')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await page.getByRole('button', { name: '2022 yılına git' }).click()
    await expect(page.locator('[data-year-stone="2022"]')).toBeInViewport()
  })

  test('crawlable pagination exists without JavaScript', async ({ page }) => {
    for (const path of ['/sayfa/2', '/sayfa/3']) {
      const response = await page.goto(path)
      expect(response?.status()).toBe(200)
      expect(await page.getByRole('feed').locator('article').count()).toBeGreaterThan(0)
    }
  })

  test('post page has structured data, hreflang and the translation link', async ({ page }) => {
    await page.goto('/paristen-virginiaya-dynamodb-tasima-gunlugu')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/DynamoDB/)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://mcanvar.dev/paristen-virginiaya-dynamodb-tasima-gunlugu'
    )
    await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
      'href',
      /\/en\/paris-to-virginia/
    )

    const types = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((nodes) =>
        nodes.flatMap((n) =>
          (JSON.parse(n.textContent ?? '{}')['@graph'] ?? []).map(
            (g: { '@type': string }) => g['@type']
          )
        )
      )
    expect(types).toEqual(
      expect.arrayContaining(['BlogPosting', 'BreadcrumbList', 'FAQPage', 'WebSite', 'Person'])
    )

    await page.getByRole('link', { name: 'Read in English →' }).click()
    await expect(page).toHaveURL(/\/en\/paris-to-virginia-dynamodb-migration-log$/)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
  })

  test('drafts are not public', async ({ page }) => {
    const response = await page.goto('/en/why-a-horizontal-homepage')
    expect(response?.status()).toBe(404)
    await expect(page.getByText('You wandered off the trail.')).toBeVisible()
  })

  test('GEO files are served', async ({ request }) => {
    const md = await request.get('/paristen-virginiaya-dynamodb-tasima-gunlugu.md')
    expect(md.headers()['content-type']).toContain('text/markdown')
    expect(await md.text()).toContain('# Paris')

    const llms = await request.get('/llms.txt')
    expect(await llms.text()).toContain('## Posts (English)')

    const robots = await request.get('/robots.txt')
    const robotsText = await robots.text()
    expect(robotsText).toContain('User-Agent: GPTBot')
    expect(robotsText).toContain('Disallow: /admin')

    const sitemap = await request.get('/sitemap.xml')
    expect(await sitemap.text()).toContain('hreflang="en"')
  })

  test('comment goes to moderation', async ({ page }) => {
    await page.goto('/paristen-virginiaya-dynamodb-tasima-gunlugu')
    await page.getByLabel('Adın').fill('Test Okur')
    await page.getByLabel('Yorumun').fill('Bu bir deneme yorumudur, teşekkürler.')
    await page.getByRole('button', { name: 'Gönder' }).click()
    await expect(page.getByRole('status')).toHaveText(/onaylandıktan sonra/)
  })
})
