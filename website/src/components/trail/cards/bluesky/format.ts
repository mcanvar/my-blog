import { formatDayMonth, yearOf } from '@/lib/format'
import type { Locale } from '@/lib/types'

/**
 * When a quoted post was written: its day and month in the year of the post that quotes it, else
 * only its year. Absolute and decided by the two dates alone, so cached HTML never goes stale.
 */
export function formatQuoteDate(iso: string, postIso: string, locale: Locale): string {
  const year = yearOf(iso)
  return year === yearOf(postIso) ? formatDayMonth(iso, locale) : String(year)
}
