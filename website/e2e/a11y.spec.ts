import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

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
})
