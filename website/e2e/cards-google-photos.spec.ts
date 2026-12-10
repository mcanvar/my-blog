import AxeBuilder from '@axe-core/playwright'
import { devices, expect, test, type Page } from '@playwright/test'
import { openGalleryWith } from './gallery'

const GALLERY = 'source=google-photos'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

async function auditDialog(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .include('dialog[open]')
    .withTags(TAGS)
    .analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

test.describe('Google Photos viewer', () => {
  test.use({ reducedMotion: 'reduce' })

  test('pages through every photo of a moment, then closes and gives focus back', async ({
    page,
  }) => {
    const card = await openGalleryWith(page, `${GALLERY}&locale=en`, (p) =>
      p.getByRole('button', { name: 'Open 7 photos: Crossing the Kaçkars, three days' })
    )
    await card.first().click()
    const dialog = page.getByRole('dialog', { name: 'Crossing the Kaçkars, three days' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()

    const position = dialog.locator('[aria-live="polite"]')
    await expect(position).toHaveText(/^1 \/ 7Photo 1 of 7: Illustration/)
    await page.keyboard.press('ArrowRight')
    await expect(position).toContainText('Photo 2 of 7')
    await dialog.getByRole('button', { name: 'Next photo' }).click()
    await expect(position).toContainText('Photo 3 of 7')
    await page.keyboard.press('End')
    await expect(position).toContainText('Photo 7 of 7')
    await page.keyboard.press('ArrowRight')
    await expect(position).toContainText('Photo 1 of 7')
    await dialog.getByRole('button', { name: 'Previous photo' }).click()
    await expect(position).toContainText('Photo 7 of 7')
    await expect(dialog.getByRole('img')).toHaveCount(1)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(card.first()).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')

    // It starts from the first photo again, and a click beside the photo closes it.
    await card.first().click()
    await expect(position).toContainText('Photo 1 of 7')
    await page.mouse.click(8, 300)
    await expect(dialog).toBeHidden()
    await expect(card.first()).toBeFocused()
  })

  test('shows a single photo with its caption and no paging', async ({ page }) => {
    const card = await openGalleryWith(page, `${GALLERY}&locale=tr`, (p) =>
      p.getByRole('button', { name: 'Fotoğrafı aç: Bulutkaya Yaylası' })
    )
    await card.first().click()
    const dialog = page.getByRole('dialog', { name: 'Bulutkaya Yaylası' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Yukarı Sırt')
    await expect(dialog).toContainText('Pixel 9 Pro · ƒ/1.7 · ISO 50')
    await expect(dialog.getByRole('button', { name: 'Sonraki fotoğraf' })).toHaveCount(0)
    await expect(dialog.locator('[aria-live]')).toHaveCount(0)
    // The photo is never drawn larger than it is.
    const box = await dialog.getByRole('img').boundingBox()
    expect(box!.width).toBeLessThanOrEqual(1600)
    await dialog.getByRole('img').click()
    await expect(dialog).toBeVisible()
    // A drag that starts on the photo and ends beside it is not a click on the backdrop.
    await page.mouse.move(box!.x + 40, box!.y + 40)
    await page.mouse.down()
    await page.mouse.move(8, 300)
    await page.mouse.up()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Kapat' }).click()
    await expect(dialog).toBeHidden()
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`has no axe violations when open · ${theme}`, async ({ page }) => {
      const card = await openGalleryWith(page, `${GALLERY}&locale=en&theme=${theme}`, (p) =>
        p.getByRole('button', { name: /^Open 5 photos: Kuzgun Ridge walk/ })
      )
      await card.first().click()
      await expect(page.getByRole('dialog')).toBeVisible()
      expect(await auditDialog(page)).toEqual([])
    })
  }

  test('keeps the trail still while it is open', async ({ page }) => {
    await page.goto('/sayfa/3')
    const track = page.getByRole('region', { name: 'Yazılar' })
    await page.getByRole('button', { name: /^5 fotoğrafı aç: Kuzgun Sırtı yürüyüşü/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Kuzgun Sırtı yürüyüşü' })
    await expect(dialog).toBeVisible()
    const left = await track.evaluate((el) => el.scrollLeft)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(dialog.locator('[aria-live]')).toContainText('Fotoğraf 3, toplam 5')
    await page.mouse.move(700, 400)
    await page.mouse.wheel(0, 800)
    await page.waitForTimeout(300)
    expect(await track.evaluate((el) => el.scrollLeft)).toBe(left)
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })
})

test.describe('Google Photos viewer on a phone', () => {
  const { defaultBrowserType: _, ...pixel } = devices['Pixel 7']
  test.use({ ...pixel, reducedMotion: 'reduce' })

  test('opens over the whole screen from inside the sideways trail', async ({ page }) => {
    await page.goto('/sayfa/3')
    const button = page.getByRole('button', { name: /^5 fotoğrafı aç: Kuzgun Sırtı yürüyüşü/ })
    await button.tap()
    const dialog = page.getByRole('dialog', { name: 'Kuzgun Sırtı yürüyüşü' })
    await expect(dialog).toBeVisible()
    const viewport = page.viewportSize()!
    expect(await dialog.boundingBox()).toEqual({
      x: 0,
      y: 0,
      width: viewport.width,
      height: viewport.height,
    })
    for (const name of ['Kapat', 'Önceki fotoğraf', 'Sonraki fotoğraf']) {
      const box = await dialog.getByRole('button', { name }).boundingBox()
      expect(box!.width).toBeGreaterThanOrEqual(44)
      expect(box!.height).toBeGreaterThanOrEqual(44)
    }
    await dialog.getByRole('button', { name: 'Sonraki fotoğraf' }).tap()
    await expect(dialog.locator('[aria-live]')).toContainText('Fotoğraf 2, toplam 5')
    await dialog.getByRole('button', { name: 'Kapat' }).tap()
    await expect(dialog).toBeHidden()
  })
})
