import { describe, expect, it } from 'vitest'
import { incomingThreadCount, syncedThreadMore, threadCount } from './threads'

describe('counting a thread', () => {
  it('takes the API’s own count when it gives one, whatever the run read', () => {
    expect(threadCount(3, 1, true)).toEqual({ threadMore: 3, known: true })
    expect(threadCount(3, 0, false)).toEqual({ threadMore: 3, known: true })
    expect(threadCount(0, 2, true)).toEqual({ threadMore: 0, known: true })
    expect(threadCount(-1, 0, true)).toEqual({ threadMore: 0, known: true })
    expect(threadCount(249, 0, true)).toEqual({ threadMore: 100, known: true })
  })

  it('counts the continuations a run read from the newest post, and nothing else', () => {
    expect(threadCount(null, 4, true)).toEqual({ threadMore: 4, known: true })
    expect(threadCount(null, 0, true)).toEqual({ threadMore: 0, known: true })
    expect(threadCount(null, 130, true)).toEqual({ threadMore: 100, known: true })
    // A run that continued from a cursor did not read what came before it.
    expect(threadCount(null, 4, false)).toEqual({ threadMore: 0, known: false })
  })

  it('reads the count an incoming item carries', () => {
    const item = (threadMore: number, incomplete?: string[]) => ({
      payload: { threadMore },
      ...(incomplete ? { incomplete } : {}),
    })
    expect(incomingThreadCount(item(3))).toEqual({ threadMore: 3, known: true })
    expect(incomingThreadCount(item(0, ['threadMore']))).toEqual({ threadMore: 0, known: false })
    expect(incomingThreadCount(item(2, ['stats']))).toEqual({ threadMore: 2, known: true })
  })

  it('never lowers a stored count, and keeps it when the run could not count', () => {
    expect(syncedThreadMore(undefined, { threadMore: 4, known: true })).toBe(4)
    expect(syncedThreadMore(undefined, { threadMore: 0, known: false })).toBe(0)
    expect(syncedThreadMore(4, { threadMore: 6, known: true })).toBe(6)
    expect(syncedThreadMore(6, { threadMore: 4, known: true })).toBe(6)
    expect(syncedThreadMore(6, { threadMore: 0, known: false })).toBe(6)
    // Whatever an unknown count says, it changes nothing.
    expect(syncedThreadMore(6, { threadMore: 9, known: false })).toBe(6)
    expect(syncedThreadMore(undefined, { threadMore: 3, known: false })).toBe(0)
  })
})
