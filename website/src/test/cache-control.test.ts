import { describe, expect, it } from 'vitest'
import { cacheLifetimes } from './cache-control'

describe('cache lifetimes', () => {
  it('reads what main sent for the homepage and the trail API: a year and twelve minutes', () => {
    expect(cacheLifetimes('s-maxage=120, stale-while-revalidate=31535880')).toEqual({
      shared: 31_536_000,
      browser: undefined,
      staleOnError: Infinity,
    })
    expect(cacheLifetimes('public, s-maxage=120, stale-while-revalidate=600')).toEqual({
      shared: 720,
      browser: undefined,
      staleOnError: Infinity,
    })
  })

  it('reads a page built on each request as kept by no cache', () => {
    expect(cacheLifetimes('private, no-cache, no-store, max-age=0, must-revalidate')).toEqual({
      shared: 0,
      browser: 0,
      staleOnError: 0,
    })
  })

  it('reads a CDN lifetime with no stale answers', () => {
    expect(
      cacheLifetimes('public, max-age=0, s-maxage=10, must-revalidate, stale-if-error=0')
    ).toEqual({ shared: 10, browser: 0, staleOnError: 0 })
    expect(cacheLifetimes('public, max-age=5')).toEqual({
      shared: 5,
      browser: 5,
      staleOnError: Infinity,
    })
    expect(cacheLifetimes(null)).toEqual({
      shared: undefined,
      browser: undefined,
      staleOnError: Infinity,
    })
  })
})
