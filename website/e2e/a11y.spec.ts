import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

async function audit(page: Page, skipRules: string[] = []) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(TAGS)
    .disableRules(skipRules)
    .analyze()
  return violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    targets: v.nodes
      .slice(0, 5)
      .map((n) => `${n.target.join(' ')} — ${n.failureSummary?.split('\n').pop()}`),
  }))
}

const PUBLIC_PAGES = [
  '/',
  '/sayfa/2',
  '/sayfa/3',
  '/paristen-virginiaya-dynamodb-tasima-gunlugu',
  '/arsiv',
  '/etiket/aws',
  '/hakkimda',
  '/gizlilik',
  '/bu-sayfa-yok',
  '/en',
  '/en/paris-to-virginia-dynamodb-migration-log',
]

test.describe('accessibility (axe)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const path of PUBLIC_PAGES) {
      test(`${path} · ${scheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
        await page.goto(path)
        // 404s arrive through the client payload; audit what visitors see.
        await page.locator('main#main').waitFor()
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)
        // Next 16 renders notFound() under the [locale] root layout on the client (error shell). The
        // markup is the same as every other page, but axe then misreads the skip link as content
        // outside a landmark; that one rule is skipped on 404s only.
        expect(await audit(page, path === '/bu-sayfa-yok' ? ['region'] : [])).toEqual([])
      })
    }
  }

  // Admin runs without sign-in only in `next dev` with fixtures.
  for (const path of [
    '/admin',
    '/admin/posts',
    '/admin/posts/p-migration-tr',
    '/admin/comments',
    '/admin/settings',
    '/admin/media',
    // The card gallery: every card at every size, both trails, both themes.
    '/admin/timeline/cards?locale=tr&theme=light',
    '/admin/timeline/cards?locale=tr&theme=dark',
    '/admin/timeline/cards?locale=en&theme=light',
    '/admin/timeline/cards?locale=en&theme=dark',
    // It is paged like the inbox.
    '/admin/timeline/cards?locale=tr&theme=dark&page=2',
    // The approval inbox: a page of pending items and a page of approved ones, with live cards.
    '/admin/timeline',
    '/admin/timeline?status=APPROVED',
    // Connecting a source and its last run.
    '/admin/sources',
  ]) {
    test(`${path}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'admin is desktop-first')
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      expect(await audit(page)).toEqual([])
    })
  }
})

test.describe('keyboard', () => {
  test('skip link is the first stop and jumps to the content', async ({ page }) => {
    await page.goto('/')
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'İçeriğe geç' })
    await expect(skip).toBeFocused()
    await skip.press('Enter')
    await expect(page).toHaveURL(/#main$/)
  })

  test('the trail scrolls with the arrow keys', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'keyboard scrolling is a desktop concern')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const track = page.getByRole('region', { name: 'Yazılar' })
    await track.focus()
    await expect(track).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    await page.keyboard.press('Home')
    // Scroll snapping settles on the first snap point, a few pixels in.
    await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBeLessThan(24)
  })

  test('⌘K opens search, Escape closes it and focus comes back', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'shortcut is for keyboards')
    await page.goto('/')
    const trigger = page.getByRole('button', { name: /^Ara/ }).first()
    await trigger.focus()
    await page.keyboard.press('ControlOrMeta+k')
    const input = page.getByRole('combobox')
    await expect(input).toBeFocused()
    await input.fill('dynamo')
    await expect(page.getByRole('option').first()).toContainText('DynamoDB')
    await page.keyboard.press('Escape')
    await expect(input).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  for (const scheme of ['light', 'dark'] as const) {
    for (const [kind, selector] of [
      ['a post', 'article.trail-card'],
      ['an external', 'article.ext-card'],
    ] as const) {
      test(`${kind} card tabbed to shows a ring all around · ${scheme}`, async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'tabbing through the trail is for keyboards')
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
        await page.goto('/')
        const card = await tabToCard(page, selector)
        expect(await ringCoverage(page, card)).toEqual({ top: 1, right: 1, bottom: 1, left: 1 })
      })
    }
  }
})

async function tabToCard(page: Page, selector: string) {
  for (let stop = 0; stop < 40; stop++) {
    await page.keyboard.press('Tab')
    const index = await page.evaluate(
      (s) => document.activeElement?.closest<HTMLElement>(s)?.dataset.index,
      selector
    )
    if (index !== undefined) return page.locator(`${selector}[data-index="${index}"]`)
  }
  throw new Error(`no ${selector} within 40 tab stops`)
}

/**
 * The share of each edge of a focused card (corners aside) along which at least 2px next to the
 * edge change by 3:1 or more against the same card unfocused: 1 is a ring all around.
 */
async function ringCoverage(page: Page, card: Locator) {
  await expect(card.locator(':focus-visible')).toHaveCount(1)
  await expect(card).toBeInViewport({ ratio: 1 })
  const focused = await card.screenshot()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await expect(card.locator(':focus')).toHaveCount(0)
  const plain = await card.screenshot()
  return page.evaluate(
    async ([a, b]) => {
      const pixels = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        const canvas = new OffscreenCanvas(image.width, image.height)
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        return context.getImageData(0, 0, image.width, image.height)
      }
      const [on, off] = await Promise.all([pixels(a), pixels(b)])
      const { width, height } = on
      const channel = (v: number) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4
      const luminance = (d: Uint8ClampedArray, i: number) =>
        0.2126 * channel(d[i]!) + 0.7152 * channel(d[i + 1]!) + 0.0722 * channel(d[i + 2]!)
      const changed = (x: number, y: number) => {
        const i = (y * width + x) * 4
        const [l1, l2] = [luminance(on.data, i), luminance(off.data, i)]
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) >= 3
      }
      const scale = devicePixelRatio
      const band = Math.round(8 * scale)
      const corner = Math.round(24 * scale)
      const edge = (length: number, at: (along: number, depth: number) => [number, number]) => {
        let covered = 0
        for (let along = corner; along < length - corner; along++) {
          let count = 0
          for (let depth = 0; depth < band; depth++) if (changed(...at(along, depth))) count++
          if (count >= 2 * scale) covered++
        }
        return covered / (length - 2 * corner)
      }
      return {
        top: edge(width, (x, d) => [x, d]),
        right: edge(height, (y, d) => [width - 1 - d, y]),
        bottom: edge(width, (x, d) => [x, height - 1 - d]),
        left: edge(height, (y, d) => [d, y]),
      }
    },
    [focused.toString('base64'), plain.toString('base64')] as const
  )
}
