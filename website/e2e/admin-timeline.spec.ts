import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { TRAIL_API_CACHE_CONTROL } from '../src/lib/data/trail-freshness'

/*
 * The approval inbox, against the fixture store (fixtures + `next dev` only). The store lives as
 * long as the dev server and the other specs count what is on the trails, so every test puts back
 * what it changed, and none depends on the order they run in.
 */

type Locale = 'tr' | 'en'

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

/** Every entry `/api/trail` serves for one trail, with the page it is on. */
async function trail(request: APIRequestContext, locale: Locale) {
  const entries = new Map<string, { size?: string; page: number }>()
  for (let n = 1; ; n++) {
    const response = await request.get(`/api/trail?locale=${locale}&page=${n}`)
    const data = (await response.json()) as {
      items: { id: string; size?: string }[]
      totalPages: number
    }
    for (const item of data.items) entries.set(item.id, { size: item.size, page: n })
    if (n >= data.totalPages) return entries
  }
}

const trailPath = (locale: Locale, n: number) =>
  n === 1 ? (locale === 'tr' ? '/' : '/en') : locale === 'tr' ? `/sayfa/${n}` : `/en/page/${n}`

/** The card is on the trail page that /api/trail puts it on; that page's path. */
async function expectOnTrail(page: Page, request: APIRequestContext, locale: Locale, id: string) {
  const entry = (await trail(request, locale)).get(id)
  expect(entry, `${id} on the ${locale} trail`).toBeDefined()
  const path = trailPath(locale, entry!.page)
  await page.goto(path)
  await expect(page.locator(`article[aria-labelledby="card-${id}"]`)).toBeAttached()
  return path
}

/** Whether the first answers of the trail page and of the trail API, asked together, carry it. */
async function firstAnswers(request: APIRequestContext, locale: Locale, path: string, id: string) {
  const [html, entries, api] = await Promise.all([
    request.get(path).then((response) => response.text()),
    trail(request, locale),
    request.get(`/api/trail?locale=${locale}&page=1`),
  ])
  expect(api.headers()['cache-control']).toBe(TRAIL_API_CACHE_CONTROL)
  return { page: html.includes(id), api: entries.has(id) }
}

/** The inbox's live region, where each change is announced. */
const announced = (page: Page) => page.getByRole('main').getByRole('status')

async function expectOffTrail(request: APIRequestContext, locale: Locale, id: string) {
  expect((await trail(request, locale)).has(id), `${id} on the ${locale} trail`).toBe(false)
}

test.describe('timeline inbox', () => {
  test('approving a pending item puts it on its trail; back to pending takes it off', async ({
    page,
    request,
  }) => {
    const id = 'bluesky:3m6elongtext2'
    await expectOffTrail(request, 'en', id)

    const item = await openItem(page, 'PENDING', id)
    await item.getByRole('button', { name: 'Approve' }).click()
    await expect(announced(page)).toContainText('Approved: Bluesky post')
    await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
    await expectOnTrail(page, request, 'en', id)
    await expectOffTrail(request, 'tr', id)

    const approved = await openItem(page, 'APPROVED', id)
    await approved.getByRole('button', { name: 'Back to pending' }).click()
    await expect(announced(page)).toContainText('Back to pending')
    await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
    await expectOffTrail(request, 'en', id)
    await openItem(page, 'PENDING', id)
  })

  test('hiding an approved item takes it off its trail until it is approved again', async ({
    page,
    request,
  }) => {
    const id = 'google-maps:fx-hillside-bakery'
    // Seen on the page and in the API first, so every cache on the way holds it.
    const path = await expectOnTrail(page, request, 'en', id)

    const item = await openItem(page, 'APPROVED', id)
    await item.getByRole('button', { name: 'Hide' }).click()
    await expect(announced(page)).toContainText('Hidden: Review of')
    // The first visit after the change already goes without it: nothing waits for another.
    expect(await firstAnswers(request, 'en', path, id)).toEqual({ page: false, api: false })
    await page.goto(path)
    await expect(page.locator(`article[aria-labelledby="card-${id}"]`)).toHaveCount(0)

    const hidden = await openItem(page, 'HIDDEN', id)
    await hidden.getByRole('button', { name: 'Approve' }).click()
    await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
    expect(await firstAnswers(request, 'en', path, id)).toEqual({ page: true, api: true })
    await expectOnTrail(page, request, 'en', id)
  })

  test('a photo cannot be approved until every alt text is filled', async ({ page, request }) => {
    const id = 'google-photos:fx-moment-two'
    const item = await openItem(page, 'PENDING', id)
    const turkish = item.getByRole('group', { name: 'Words on the Turkish trail' })
    const alt = turkish.getByLabel('Alt text, photo 2 of 2')
    const original = await alt.inputValue()
    expect(original).not.toBe('')
    const approve = item.getByRole('button', { name: 'Approve' })

    await alt.fill('')
    await expect(approve).toBeDisabled()
    await expect(approve).toHaveAccessibleDescription(/Turkish trail: photo 2 needs an alt text\./)
    await approve.click({ force: true })
    await expect(announced(page)).toHaveText('')
    await expect(item).toBeVisible()

    await alt.fill(original)
    await expect(approve).toBeEnabled()
    await approve.click()
    await expect(announced(page)).toContainText('Approved:')
    await expectOnTrail(page, request, 'tr', id)
    await expectOnTrail(page, request, 'en', id)

    const approved = await openItem(page, 'APPROVED', id)
    await expect(
      approved
        .getByRole('group', { name: 'Words on the Turkish trail' })
        .getByLabel('Alt text, photo 2 of 2')
    ).toHaveValue(original)
    await approved.getByRole('button', { name: 'Back to pending' }).click()
    await expect(page.locator(`li[data-id="${id}"]`)).toHaveCount(0)
    await expectOffTrail(request, 'tr', id)
    await expectOffTrail(request, 'en', id)
  })

  test('size and trails are previewed at once and saved with the item', async ({
    page,
    request,
  }) => {
    const id = 'bluesky:3m2pd4hyzrn2k'
    let item = await openItem(page, 'APPROVED', id)
    const size = (name: string) => item.getByRole('radio', { name })
    const english = () => item.getByRole('checkbox', { name: 'EN (English trail)' })
    await expect(size('1×1')).toBeChecked()
    await expect(english()).not.toBeChecked()
    // The only trail an item is on cannot be switched off.
    await expect(item.getByRole('checkbox', { name: 'TR (Turkish trail)' })).toBeDisabled()

    await size('2×1').check()
    await expect(item.locator('figure article[data-size="2x1"]')).toBeVisible()
    await english().check()
    await item.getByRole('button', { name: 'Save changes' }).click()
    await expect(announced(page)).toContainText('Saved:')

    item = await openItem(page, 'APPROVED', id)
    await expect(size('2×1')).toBeChecked()
    await expect(english()).toBeChecked()
    expect((await trail(request, 'en')).get(id)?.size).toBe('2x1')
    expect((await trail(request, 'tr')).get(id)?.size).toBe('2x1')

    await size('1×1').check()
    await english().uncheck()
    await item.getByRole('button', { name: 'Save changes' }).click()
    await expect(announced(page)).toContainText('Saved:')
    item = await openItem(page, 'APPROVED', id)
    await expect(size('1×1')).toBeChecked()
    await expectOffTrail(request, 'en', id)
    expect((await trail(request, 'tr')).get(id)?.size).toBe('1x1')
  })

  test('delete asks first, and keeping the item leaves it as it was', async ({ page }) => {
    const id = 'youtube:edgePlen000'
    const item = await openItem(page, 'PENDING', id)
    const remove = item.getByRole('button', { name: 'Delete…' })
    await remove.click()
    const confirm = item.getByRole('group', { name: /^Delete this item for good\?/ })
    await expect(confirm.getByRole('button', { name: 'Keep it' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    await expect(remove).toBeFocused()
    await openItem(page, 'PENDING', id)
  })

  test('a change made after the session ended opens the sign-in page', async ({ page }) => {
    const id = 'bluesky:3m6elongtext2'
    const item = await openItem(page, 'PENDING', id)
    // What the proxy answers a Server Action without an admin session (fixtures never refuse).
    await page.route('**/admin/timeline**', (route) =>
      route.request().method() === 'POST' && route.request().headers()['next-action']
        ? route.fulfill({
            status: 401,
            headers: { 'content-type': 'text/plain', 'x-action-redirect': '/admin/login;push' },
            body: 'You are signed out. Sign in again.',
          })
        : route.fallback()
    )
    await item.getByRole('button', { name: 'Approve' }).click()
    await expect(page).toHaveURL(/\/admin\/login$/)
    await page.unrouteAll()
    await openItem(page, 'PENDING', id)
  })

  test('the gallery and the sidebar point to the inbox', async ({ page }) => {
    await page.goto('/admin')
    const nav = page.getByRole('navigation', { name: 'Admin' })
    await nav.getByRole('link', { name: /^Timeline/ }).click()
    await expect(page).toHaveURL(/\/admin\/timeline$/)
    await expect(page.getByRole('link', { name: /^Pending \d+$/ })).toHaveAttribute(
      'aria-current',
      'page'
    )
    await expect(nav.getByRole('link', { name: /^Timeline \d+$/ })).toBeVisible()
    await page.getByRole('link', { name: 'Card gallery' }).click()
    await expect(page).toHaveURL(/\/admin\/timeline\/cards$/)
  })
})
