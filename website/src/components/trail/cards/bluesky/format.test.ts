import { describe, expect, it } from 'vitest'
import { formatQuoteDate } from './format'

describe('formatQuoteDate', () => {
  it('gives day and month when the quote is from the same year as the post', () => {
    expect(formatQuoteDate('2026-07-29T20:10:00Z', '2026-07-30T12:45:00Z', 'tr')).toBe('29 Tem')
    expect(formatQuoteDate('2026-07-29T20:10:00Z', '2026-07-30T12:45:00Z', 'en')).toBe('Jul 29')
  })

  it('gives only the year when the quote is older', () => {
    expect(formatQuoteDate('2023-09-03T10:00:00Z', '2026-03-12T12:00:00Z', 'en')).toBe('2023')
    // New Year's Eve in UTC is already the next year in Istanbul.
    expect(formatQuoteDate('2025-12-31T22:30:00Z', '2026-01-02T10:00:00Z', 'tr')).toBe('1 Oca')
  })
})
