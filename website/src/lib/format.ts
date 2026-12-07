import { site } from './site'
import type { Locale } from './types'

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}:${JSON.stringify(options)}`
  let value = formatters.get(key)
  if (!value) {
    value = new Intl.DateTimeFormat(site.htmlLang[locale], { timeZone: site.timeZone, ...options })
    formatters.set(key, value)
  }
  return value
}

/** Absolute dates (not "3 days ago") so cached HTML never goes stale or mismatches on hydration. */
export function formatDate(iso: string, locale: Locale): string {
  return formatter(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso))
}

export function formatShortDate(iso: string, locale: Locale): string {
  return formatter(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(iso)
  )
}

export function formatMonth(iso: string, locale: Locale): string {
  return formatter(locale, { month: 'short' }).format(new Date(iso))
}

/** "3 Kas", "Nov 3": a date in a year the reader already knows. */
export function formatDayMonth(iso: string, locale: Locale): string {
  return formatter(locale, { day: 'numeric', month: 'short' }).format(new Date(iso))
}

/** "Ekim 2026", "October 2026". */
export function formatMonthYear(iso: string, locale: Locale): string {
  return formatter(locale, { month: 'long', year: 'numeric' }).format(new Date(iso))
}

/** "15 Ağu 2026 Cmt", "Sat, Aug 15, 2026": each language puts the weekday where it goes. */
export function formatWeekdayDate(iso: string, locale: Locale): string {
  return formatter(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso))
}

export function formatDateTime(iso: string, locale: Locale): string {
  return formatter(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

const counters = new Map<Locale, Intl.NumberFormat>()

/** Counts as the platforms show them: "86", "1.2K", "1,2 B". */
export function formatCount(count: number, locale: Locale): string {
  let counter = counters.get(locale)
  if (!counter) {
    counter = new Intl.NumberFormat(site.htmlLang[locale], { notation: 'compact' })
    counters.set(locale, counter)
  }
  return counter.format(count)
}

export function yearOf(iso: string): number {
  return Number(formatter('en', { year: 'numeric' }).format(new Date(iso)))
}
