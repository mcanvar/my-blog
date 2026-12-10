import 'server-only'
import { forgetExternalEntries } from '../data/public'
import type { Locale } from '../types'

/**
 * After a change in the inbox, the server instance that made it serves the trails anew at once.
 * Every other instance and the CDN catch up by time alone (see `TRAIL_FRESHNESS`): Amplify Hosting
 * has no on-demand revalidation. The trail pages are built on each request, so no page or data
 * cache entry of Next.js holds the entries to revalidate.
 */
export function refreshTrails(locales: Locale[]) {
  if (locales.length === 0) return
  forgetExternalEntries(locales)
}
