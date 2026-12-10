import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

/*
 * The sources page, against the fixture store (fixtures + `next dev` only): Bluesky is connected
 * to an invented account whose feed the fixtures serve (src/lib/data/fixtures/bluesky-feed.ts),
 * and "Sync now" runs the real sync against it. The store lives as long as the dev server, so the
 * test puts back what it changed: it deletes the items it brought in.
 */

/** The badge beside Timeline in the sidebar: items waiting for approval. */
async function pendingBadge(page: Page): Promise<number> {
  const link = page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: /^Timeline/ })
  return Number((await link.textContent())?.replace(/\D/g, '') || 0)
}

test.describe('sources', () => {
  test('look up the account, save it, sync it, and find its posts pending in the inbox', async ({
    page,
  }) => {
    await page.goto('/admin/sources')
    await page.waitForLoadState('networkidle')
    const nav = page.getByRole('navigation', { name: 'Admin' })
    await expect(nav.getByRole('link', { name: 'Sources' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { name: 'Bluesky' })).toBeVisible()
    // The page has a section per source; this test is Bluesky's.
    const bluesky = page.getByRole('region', { name: 'Bluesky' })

    // The account, as Bluesky (here: the fixtures) says it is.
    const handle = bluesky.getByLabel('Handle')
    await handle.fill('nobody.example.com')
    await bluesky.getByRole('button', { name: 'Look up' }).click()
    await expect(page.getByText('Bluesky has no account with this handle.')).toBeVisible()
    await expect(bluesky.getByRole('button', { name: 'Save' })).toBeDisabled()
    await handle.fill('@BS.mcanvar.dev')
    await bluesky.getByRole('button', { name: 'Look up' }).click()
    await expect(handle).toHaveValue('bs.mcanvar.dev')
    await expect(page.getByText('did:plc:fixturetrailbskyaccount2')).toBeVisible()
    await expect(bluesky.getByLabel('Cut-off (UTC)')).toHaveValue('2026-11-26T00:00')

    // A change is saved, and put back.
    const language = bluesky.getByLabel('Default language')
    const save = bluesky.getByRole('button', { name: 'Save' })
    await expect(save).toBeDisabled()
    await language.selectOption('en')
    await save.click()
    await expect(save).toHaveAccessibleDescription('Saved.')
    await language.selectOption('tr')
    await save.click()
    await expect(bluesky.getByRole('button', { name: 'Save' })).toBeDisabled()

    // Sync now: the posts since the cut-off arrive as pending, and the sidebar counts them.
    const before = await pendingBadge(page)
    await bluesky.getByRole('button', { name: 'Sync now' }).click()
    const status = bluesky.getByText(/^Synced: /)
    await expect(status).toHaveText('Synced: 5 new, 0 updated, 0 unchanged, 1 unreadable.')
    await expect.poll(() => pendingBadge(page)).toBe(before + 5)
    const lastRun = bluesky.getByRole('heading', { name: 'Last run' }).locator('..')
    await expect(lastRun.getByText('· Sync now · 1 page read')).toBeVisible()
    await expect(lastRun.locator('dd').first()).toHaveText('5')
    await lastRun.getByText('1 post could not be read').click()
    await expect(lastRun.getByText(/is not one the card shows/)).toBeVisible()
    // The page with a run to show, its unreadable posts open (a11y.spec.ts audits it before).
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([])

    // A second run finds them as stored and writes nothing.
    await bluesky.getByRole('button', { name: 'Sync now' }).click()
    await expect(status).toHaveText('Synced: 0 new, 0 updated, 5 unchanged, 1 unreadable.')

    // In the inbox: the newest pending items, whose images Approve copies to the site first.
    await bluesky.getByRole('link', { name: 'Open the inbox' }).click()
    await expect(page).toHaveURL(/\/admin\/timeline$/)
    await page.waitForLoadState('networkidle')
    const synced = page.locator('li[data-id^="bluesky:3n"]')
    await expect(synced).toHaveCount(5)
    const ids = await synced.evaluateAll((items) => items.map((item) => item.dataset.id!))
    for (const id of ids) {
      const approve = page.locator(`li[data-id="${id}"]`).getByRole('button', { name: 'Approve' })
      await expect(approve).toHaveAccessibleDescription(
        /^Approve copies the avatar\b.* from Bluesky to the site first\.$/
      )
    }

    // Put the store back as it was.
    for (const id of ids) {
      const item = page.locator(`li[data-id="${id}"]`)
      await item.getByRole('button', { name: 'Delete…' }).click()
      await item.getByRole('button', { name: 'Delete', exact: true }).click()
      await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
    }
    await page.reload()
    await expect.poll(() => pendingBadge(page)).toBe(before)
  })
})
