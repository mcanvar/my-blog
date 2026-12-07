import { describe, expect, it } from 'vitest'
import { filledStars, letterAvatar, MAX_THUMBNAILS, thumbnails } from './format'

describe('filledStars', () => {
  it('fills one star per point of the rating', () => {
    for (const rating of [1, 2, 3, 4, 5]) expect(filledStars(rating)).toBe(rating)
  })

  it('never draws fewer than none or more than five', () => {
    expect(filledStars(0)).toBe(0)
    expect(filledStars(-2)).toBe(0)
    expect(filledStars(7)).toBe(5)
    expect(filledStars(3.6)).toBe(4)
    expect(filledStars(Number.NaN)).toBe(0)
  })
})

describe('thumbnails', () => {
  it('shows up to two photos and counts the rest', () => {
    expect(thumbnails([])).toEqual({ shown: [], more: 0 })
    expect(thumbnails(['a'])).toEqual({ shown: ['a'], more: 0 })
    expect(thumbnails(['a', 'b'])).toEqual({ shown: ['a', 'b'], more: 0 })
    expect(thumbnails(['a', 'b', 'c'])).toEqual({ shown: ['a', 'b'], more: 1 })
    expect(thumbnails(['a', 'b', 'c', 'd', 'e']).more).toBe(5 - MAX_THUMBNAILS)
  })
})

describe('letterAvatar', () => {
  it('takes the first letter and a colour that stays with the name', () => {
    const avatar = letterAvatar('mevlüt Canvar')
    expect(avatar.letter).toBe('M')
    expect(avatar.color).toMatch(/^#[0-9a-f]{6}$/)
    expect(letterAvatar('mevlüt Canvar')).toEqual(avatar)
  })

  it('spreads names over the palette and copes with odd names', () => {
    const colors = new Set(
      ['Ada', 'Bora', 'Cem', 'Deniz', 'Ece', 'Fırat', 'Gül'].map((n) => letterAvatar(n).color)
    )
    expect(colors.size).toBeGreaterThan(2)
    expect(letterAvatar('  ').letter).toBe('?')
    expect(letterAvatar('🏔️ Hiker').letter).toBe('🏔')
  })
})
