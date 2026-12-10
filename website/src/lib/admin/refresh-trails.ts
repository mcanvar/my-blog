import 'server-only'
import { revalidatePath, updateTag } from 'next/cache'
import { CACHE_TAGS } from '../data/public'
import type { Locale } from '../types'

/**
 * The trail's cached data and the pages that show it, from a Server Action. Pages are named by the
 * routes behind the locale rewrite (`/` is served by `/tr`); a trail's later pages only by their
 * route pattern. The tag expires at once: something hidden must not be served one more time.
 */
export function refreshTrails(locales: Locale[]) {
  if (locales.length === 0) return
  updateTag(CACHE_TAGS.trail)
  for (const locale of locales) revalidatePath(`/${locale}`)
  revalidatePath('/[locale]/page/[page]', 'page')
}
