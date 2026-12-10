import type { Locator, Page } from '@playwright/test'

const galleryUrl = (query: string, n: number) =>
  `/admin/timeline/cards?${query}${n > 1 ? `&page=${n}` : ''}`

/** The card gallery is paged: opens the page of it on which `find` finds something. */
export async function openGalleryWith(
  page: Page,
  query: string,
  find: (page: Page) => Locator
): Promise<Locator> {
  for (let n = 1; ; n++) {
    await page.goto(galleryUrl(query, n))
    const found = find(page)
    if ((await found.count()) > 0) return found
    if ((await page.getByRole('link', { name: 'Next' }).count()) === 0)
      throw new Error(`Nothing found in the gallery for ${query}`)
  }
}

/** Opens each page of the gallery in turn. */
export async function* galleryPages(page: Page, query: string) {
  for (let n = 1; ; n++) {
    await page.goto(galleryUrl(query, n))
    yield n
    if ((await page.getByRole('link', { name: 'Next' }).count()) === 0) return
  }
}
