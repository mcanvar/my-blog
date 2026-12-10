import { expect, test } from '@playwright/test'
import { galleryPages, openGalleryWith } from './gallery'

/*
 * The Bluesky card clamps its text to the lines that fit (see bluesky.css). In every gallery cell
 * preset, nothing may spill out of the card's body, and no clamped text may end in a cut line.
 */

/** What is wrong with each Bluesky card on the page, as "size: problem". */
function layoutProblems() {
  const problems: string[] = []
  for (const card of document.querySelectorAll<HTMLElement>('article[data-source="bluesky"]')) {
    const size = card.dataset.size ?? 'phone'
    const body = card.querySelector('.bs-body')!
    const box = body.getBoundingClientRect()
    for (const child of body.children) {
      const rect = child.getBoundingClientRect()
      if (rect.bottom > box.bottom + 0.5 || rect.right > box.right + 0.5)
        problems.push(`${size}: ${child.className.split(' ')[0]} leaves the body`)
    }
    for (const text of body.querySelectorAll<HTMLElement>('.bs-text, .bs-quote-text, .bs-desc')) {
      const style = getComputedStyle(text)
      if (style.display === 'none') continue
      const lines = text.getBoundingClientRect().height / parseFloat(style.lineHeight)
      if (Math.abs(lines - Math.round(lines)) > 0.05)
        problems.push(`${size}: ${text.className.split(' ')[0]} shows ${lines.toFixed(2)} lines`)
    }
    // The date may give way to long counts; the counts themselves never do.
    const footer = card.querySelector('.bs')!.lastElementChild!
    const bottom = footer.getBoundingClientRect().bottom
    for (const item of footer.children) {
      if (item.tagName !== 'TIME' && item.getBoundingClientRect().top >= bottom - 1)
        problems.push(`${size}: footer drops "${item.textContent}"`)
    }
  }
  return problems
}

test.describe('Bluesky card', () => {
  for (const locale of ['tr', 'en'])
    for (const cell of ['compact', 'typical', 'roomy'])
      test(`fits every size · ${locale} · ${cell}`, async ({ page }) => {
        for await (const n of galleryPages(page, `source=bluesky&locale=${locale}&cell=${cell}`)) {
          await expect(page.locator('article[data-source="bluesky"]').first()).toBeVisible()
          expect(await page.evaluate(layoutProblems), `page ${n}`).toEqual([])
        }
      })

  test('reads counts with their meaning and leaves zero counts out', async ({ page }) => {
    const footer = async (text: string) =>
      (
        await openGalleryWith(page, 'source=bluesky&locale=en', (p) =>
          p.locator('article[data-source="bluesky"]').filter({ hasText: text })
        )
      )
        .first()
        .locator('.bs > :last-child')
    await expect((await footer('Four frames')).locator('.sr-only')).toHaveText([
      '6 replies',
      '14 reposts',
      '210 likes',
    ])
    await expect(await footer('Nobody has seen this one yet')).toHaveText('Feb 2')
  })
})
