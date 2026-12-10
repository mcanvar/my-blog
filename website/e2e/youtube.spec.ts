import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { openGalleryWith } from './gallery'

/*
 * A YouTube card plays its video on the site, in YouTube's player, once the visitor clicks it;
 * before that nothing is asked of YouTube or Google. YouTube's hosts never resolve in these tests
 * (see playwright.config.ts): the player's requests are answered here.
 */

const PLAYER = /^https:\/\/www\.youtube-nocookie\.com\//
const YOUTUBE_OR_GOOGLE =
  /^https:\/\/(?:[a-z0-9-]+\.)*(?:youtube|youtube-nocookie|ytimg|ggpht|googleusercontent|googlevideo|google|gstatic)\.com\//
const STAND_IN = `<!doctype html><html lang="en"><head><title>Player</title></head>
<body style="margin:0;background:#000;color:#fff"><p>YouTube’s player stands in here.</p>
<button type="button">Play</button></body></html>`
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

const VIDEO = 'youtube:videoCopied' // on the Turkish trail
const SHORT = 'youtube:shortCopied' // on the English trail

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

/** Scrolls the trail until the card is there, and brings it into view. */
async function card(page: Page, id: string): Promise<Locator> {
  const article = page.locator(`article[aria-labelledby="card-${id}"]`)
  const track = page.locator('.trail-track')
  await expect(async () => {
    if ((await article.count()) === 0) {
      await track.evaluate((el) => el.scrollBy({ left: el.clientWidth }))
    }
    await expect(article).toBeAttached({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await article.scrollIntoViewIfNeeded()
  return article
}

/** Opens the page of the inbox tab that lists the item. */
async function openItem(page: Page, status: string, id: string) {
  for (let n = 1; ; n++) {
    await page.goto(`/admin/timeline?status=${status}&page=${n}`)
    await page.waitForLoadState('networkidle')
    const item = page.locator(`li[data-id="${id}"]`)
    if ((await item.count()) > 0) return item
    if ((await page.getByRole('link', { name: 'Next' }).count()) === 0) break
  }
  throw new Error(`${id} is not listed as ${status}`)
}

/** Every request the page makes from now on. */
function requests(page: Page) {
  const urls: string[] = []
  page.on('request', (request) => urls.push(request.url()))
  return urls
}

/** Answers the player's requests with a stand-in page, and records them. */
async function standIn(page: Page) {
  const asked: { url: string; referer: string | undefined }[] = []
  await page.route(PLAYER, async (route) => {
    asked.push({
      url: route.request().url(),
      referer: (await route.request().headerValue('referer')) ?? undefined,
    })
    await route.fulfill({ status: 200, contentType: 'text/html', body: STAND_IN })
  })
  return asked
}

test.describe('YouTube on the trail', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`a video plays on the site after a click, and gives the card back · ${scheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      const urls = requests(page)
      const player = await standIn(page)
      await page.goto('/')
      const video = await card(page, VIDEO)
      await page.waitForLoadState('networkidle')
      const play = video.getByRole('button', {
        name: '“Kablosuz mikrofonun yazılımını güncellemek: adım adım” videosunu burada, YouTube oynatıcısında oynat',
      })
      await expect(play).toBeAttached()
      await expect(video.getByRole('link')).toHaveCount(0)
      await expect(video.locator('iframe')).toHaveCount(0)
      expect(urls.filter((url) => YOUTUBE_OR_GOOGLE.test(url))).toEqual([])
      expect(await audit(page)).toEqual([])

      // Measured under the pointer: a card lifts a little while it is hovered.
      await video.hover({ position: { x: 40, y: 40 } })
      await page.waitForTimeout(400)
      const box = await video.boundingBox()
      await video.click({ position: { x: 40, y: 40 } })
      const frame = video.locator('iframe')
      await expect(frame).toHaveAttribute(
        'src',
        'https://www.youtube-nocookie.com/embed/videoCopied?autoplay=0&playsinline=1&rel=0&hl=tr'
      )
      await expect(frame).toHaveAttribute('title', /^YouTube oynatıcısı: Kablosuz mikrofonun/)
      await expect(frame).toBeFocused()
      await expect.poll(() => player.length).toBeGreaterThan(0)
      // Only the player was asked for, with this site's origin as the referrer YouTube requires.
      expect(urls.filter((url) => YOUTUBE_OR_GOOGLE.test(url) && !PLAYER.test(url))).toEqual([])
      expect(player[0]!.referer).toBe('http://localhost:3300/')
      // Nothing moved: the player is in the card's place.
      expect(await video.boundingBox()).toEqual(box)
      const playerBox = await frame.boundingBox()
      expect(playerBox!.width).toBeGreaterThanOrEqual(200)
      expect(playerBox!.height).toBeGreaterThanOrEqual(200)
      await expect(play).toHaveAttribute('inert', '')
      expect(await audit(page)).toEqual([])

      // A second way out: the video on YouTube, in a new tab.
      const youtube = video.getByRole('link', { name: 'YouTube’da aç (yeni sekme)' })
      await expect(youtube).toHaveAttribute('href', 'https://www.youtube.com/watch?v=videoCopied')
      await expect(youtube).toHaveAttribute('target', '_blank')
      await expect(youtube).toHaveAttribute('rel', 'noopener noreferrer')

      // Tab goes on from the player to the controls; closing gives the card and focus back.
      await youtube.focus()
      await page.keyboard.press('Tab')
      const close = video.getByRole('button', { name: 'Oynatıcıyı kapat' })
      await expect(close).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(video.locator('iframe')).toHaveCount(0)
      await expect(play).toBeFocused()
      expect(await video.boundingBox()).toEqual(box)

      // Escape on the controls closes it too.
      await page.keyboard.press('Enter')
      await expect(video.locator('iframe')).toBeAttached()
      await youtube.focus()
      await page.keyboard.press('Escape')
      await expect(video.locator('iframe')).toHaveCount(0)
      await expect(play).toBeFocused()
      expect(await audit(page)).toEqual([])
    })
  }

  test('a Short plays after a click, with sound only when the visitor does not ask for less motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const urls = requests(page)
    const player = await standIn(page)
    await page.goto('/en')
    const short = await card(page, SHORT)
    await page.waitForLoadState('networkidle')
    expect(urls.filter((url) => YOUTUBE_OR_GOOGLE.test(url))).toEqual([])
    await short
      .getByRole('button', {
        name: 'Play “Paddle boarding at sunset, no music needed #sup #fethiye” here, in YouTube’s player',
      })
      .click()
    await expect(short.locator('iframe')).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/shortCopied?autoplay=1&playsinline=1&rel=0&hl=en'
    )
    await expect.poll(() => player.length).toBe(1)
    await expect(short.getByRole('link', { name: 'Open on YouTube (new tab)' })).toHaveAttribute(
      'href',
      'https://www.youtube.com/shorts/shortCopied'
    )

    // One player at a time: playing another video closes this one.
    const other = await card(page, 'youtube:enVideoSite')
    await other.getByRole('button', { name: /^Play “Rebuilding the blog/ }).click()
    await expect(other.locator('iframe')).toBeAttached()
    await expect(page.locator('iframe[src*="youtube-nocookie"]')).toHaveCount(1)
  })
})

test.describe('YouTube in the admin', () => {
  test('the inbox and the gallery show the card as a visitor sees it, and never load the player', async ({
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'admin is desktop-first')
    const urls = requests(page)
    // Pictures not copied yet are previewed from YouTube; answer them here.
    await context.route(/^https:\/\/(?:i\.ytimg|yt3\.ggpht)\.com\//, (route) =>
      route.fulfill({ status: 404, body: '' })
    )
    const previews = await openGalleryWith(page, 'source=youtube&locale=tr', (p) =>
      p.locator('figure article[data-source="youtube"]')
    )
    await expect(previews.first()).toBeVisible()
    await expect(page.locator('figure article[data-source="youtube"] button')).toHaveCount(0)
    const link = previews.first().getByRole('link').first()
    await expect(link).toHaveAttribute(
      'href',
      /^https:\/\/www\.youtube\.com\/(?:shorts\/|watch\?v=)/
    )
    await expect(link).toHaveAttribute('target', '_blank')

    const item = await openItem(page, 'PENDING', 'youtube:shortRemote')
    const preview = item.locator('figure article')
    await expect(preview.locator('button')).toHaveCount(0)
    await preview.click({ position: { x: 40, y: 40 }, modifiers: ['ControlOrMeta'] })
    await expect(item.getByText('Could not load from YouTube').first()).toBeVisible()
    // Its pictures are not on the site yet: Approve copies them from YouTube first.
    const approve = item.getByRole('button', { name: 'Approve' })
    await expect(approve).not.toHaveAttribute('aria-disabled', 'true')
    await expect(approve).toHaveAccessibleDescription(
      "Approve copies the avatar and the Short's frame from YouTube to the site first."
    )
    await expect(item.getByRole('button', { name: 'Copy images' })).toHaveCount(1)
    await expect(page.locator('iframe')).toHaveCount(0)
    expect(await audit(page)).toEqual([])
    expect(urls.filter((url) => PLAYER.test(url))).toEqual([])
    // The admin's pages keep their isolation.
    const response = await page.goto('/admin/timeline/cards?source=youtube')
    expect(response?.headers()['cross-origin-embedder-policy']).toBe('credentialless')
  })
})
