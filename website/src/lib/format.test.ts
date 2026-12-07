import { describe, expect, it } from 'vitest'
import { formatCount, formatDayMonth, formatMonthYear, formatWeekdayDate } from './format'

describe('formatDayMonth', () => {
  it('gives day and short month in each language', () => {
    expect(formatDayMonth('2026-11-03T07:42:00Z', 'tr')).toBe('3 Kas')
    expect(formatDayMonth('2026-11-03T07:42:00Z', 'en')).toBe('Nov 3')
  })

  it('reads the day in the site time zone, not UTC', () => {
    expect(formatDayMonth('2026-12-31T22:30:00Z', 'tr')).toBe('1 Oca')
    expect(formatDayMonth('2026-12-31T22:30:00Z', 'en')).toBe('Jan 1')
  })
})

describe('formatMonthYear', () => {
  it('names the month and year, never a relative date', () => {
    expect(formatMonthYear('2026-09-28T18:10:00Z', 'en')).toBe('September 2026')
    expect(formatMonthYear('2026-09-28T18:10:00Z', 'tr')).toBe('Eylül 2026')
  })

  it('reads the month in the site time zone', () => {
    // 22:30 UTC on 30 September is already 1 October in Istanbul.
    expect(formatMonthYear('2026-09-30T22:30:00Z', 'en')).toBe('October 2026')
    expect(formatMonthYear('2026-09-30T22:30:00Z', 'tr')).toBe('Ekim 2026')
  })
})

describe('formatWeekdayDate', () => {
  it('names the weekday, in each trail’s own order', () => {
    expect(formatWeekdayDate('2026-08-15T09:40:00Z', 'en')).toBe('Sat, Aug 15, 2026')
    expect(formatWeekdayDate('2026-08-15T09:40:00Z', 'tr')).toBe('15 Ağu 2026 Cmt')
  })

  it('counts the day in the site’s time zone', () => {
    // 22:30 in UTC is already the next day in Istanbul.
    expect(formatWeekdayDate('2026-08-14T22:30:00Z', 'en')).toBe('Sat, Aug 15, 2026')
  })
})

describe('formatCount', () => {
  it('keeps small counts as they are', () => {
    expect(formatCount(0, 'en')).toBe('0')
    expect(formatCount(1, 'tr')).toBe('1')
    expect(formatCount(86, 'en')).toBe('86')
    expect(formatCount(318, 'en')).toBe('318')
  })

  it('shortens large counts the way each language does', () => {
    expect(formatCount(1_204, 'en')).toBe('1.2K')
    expect(formatCount(1_204, 'tr')).toBe('1,2\u00a0B')
    expect(formatCount(1_280, 'en')).toBe('1.3K')
    expect(formatCount(3_400, 'tr')).toBe('3,4\u00a0B')
    expect(formatCount(15_300, 'en')).toBe('15K')
    expect(formatCount(1_250_000, 'en')).toBe('1.3M')
    expect(formatCount(1_250_000, 'tr')).toBe('1,3\u00a0Mn')
  })
})
