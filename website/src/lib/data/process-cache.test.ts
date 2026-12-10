import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { freshFor, oneAtATime } from './process-cache'

const store = globalThis as { __blogProcessCache?: unknown }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  delete store.__blogProcessCache
  vi.useFakeTimers({ now: new Date('2026-12-10T12:00:00Z') })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('freshFor', () => {
  it('keeps a value for its lifetime, then waits for a new one instead of serving it', async () => {
    let version = 0
    const load = vi.fn(async (key: string) => `${key} v${++version}`)
    const cache = freshFor('test', 30, load)

    expect(await cache.get('tr')).toBe('tr v1')
    vi.advanceTimersByTime(29_999)
    expect(await cache.get('tr')).toBe('tr v1')
    expect(load).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    expect(await cache.get('tr')).toBe('tr v2')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('counts the lifetime from when the load began, however long it took', async () => {
    const slow = deferred<string>()
    const load = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValueOnce('new')
    const cache = freshFor('test', 30, load)

    const first = cache.get('tr')
    vi.advanceTimersByTime(20_000)
    slow.resolve('old')
    expect(await first).toBe('old')
    vi.advanceTimersByTime(10_000)
    expect(await cache.get('tr')).toBe('new')
  })

  it('makes the calls that come while a load runs share it, one load per key', async () => {
    const running = deferred<string>()
    const load = vi.fn((key: string) => (key === 'tr' ? running.promise : Promise.resolve(key)))
    const cache = freshFor('test', 30, load)

    const calls = [cache.get('tr'), cache.get('tr'), cache.get('en'), cache.get('tr')]
    running.resolve('tr')
    expect(await Promise.all(calls)).toEqual(['tr', 'tr', 'en', 'tr'])
    expect(load.mock.calls).toEqual([['tr'], ['en']])
  })

  it('does not join a load that began longer ago than the lifetime', async () => {
    const hung = deferred<string>()
    const load = vi.fn().mockReturnValueOnce(hung.promise).mockResolvedValueOnce('fresh')
    const cache = freshFor('test', 30, load)

    void cache.get('tr')
    vi.advanceTimersByTime(30_000)
    expect(await cache.get('tr')).toBe('fresh')
    hung.resolve('old')
    expect(await cache.get('tr')).toBe('fresh')
  })

  it('forgets a failed load, so the next call tries again', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('up')
    const cache = freshFor('test', 30, load)

    await expect(cache.get('tr')).rejects.toThrow('down')
    expect(await cache.get('tr')).toBe('up')
  })

  it('forgets the keys it is told to, and only those', async () => {
    let version = 0
    const load = vi.fn(async (key: string) => `${key} v${++version}`)
    const cache = freshFor('test', 30, load)

    await cache.get('tr')
    await cache.get('en')
    cache.forget(['tr'])
    expect(await cache.get('tr')).toBe('tr v3')
    expect(await cache.get('en')).toBe('en v2')
  })

  it('shares its entries with every copy of the module in the process', async () => {
    const load = vi.fn(async () => 'value')
    await freshFor('shared', 30, load).get('tr')
    vi.resetModules()
    const again = await import('./process-cache')
    const other = vi.fn(async () => 'other')
    expect(await again.freshFor('shared', 30, other).get('tr')).toBe('value')
    again.freshFor('shared', 30, other).forget(['tr'])
    expect(await freshFor('shared', 30, load).get('tr')).toBe('value')
    expect(load).toHaveBeenCalledTimes(2)
    expect(other).not.toHaveBeenCalled()
  })
})

describe('oneAtATime', () => {
  it('makes concurrent calls share one load, and keeps nothing after it', async () => {
    const running = deferred<string>()
    const load = vi.fn().mockReturnValueOnce(running.promise).mockResolvedValueOnce('second')
    const shared = oneAtATime('test-once', load)

    const calls = [shared('tr'), shared('tr'), shared('tr')]
    running.resolve('first')
    expect(await Promise.all(calls)).toEqual(['first', 'first', 'first'])
    expect(await shared('tr')).toBe('second')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('lets the next call try again after a failure', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('up')
    const shared = oneAtATime('test-once', load)

    const calls = [shared('tr'), shared('tr')]
    await expect(Promise.all(calls)).rejects.toThrow('down')
    expect(await shared('tr')).toBe('up')
  })
})
