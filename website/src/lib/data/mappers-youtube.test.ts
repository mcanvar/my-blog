import { describe, expect, it } from 'vitest'
import { toChannelLookup, toSourceState } from './mappers'

describe('YouTube rows and answers', () => {
  it('reads the YouTube source’s settings, written as text or kept as a map', () => {
    const config = {
      channelId: 'UCfixturechannelmcanvar1',
      handle: '@mcanvar',
      name: 'Mevlüt Canvar',
      cutoff: '2026-11-01T00:00:00.000Z',
      defaultLang: 'tr',
    }
    for (const stored of [config, JSON.stringify(config)]) {
      expect(
        toSourceState({
          id: 'youtube',
          enabled: true,
          config: stored,
          lastResult: JSON.stringify({ ranAt: '2026-12-10T12:00:00.000Z', new: 2, quota: 4 }),
        })
      ).toMatchObject({ source: 'youtube', settings: config, lastResult: { new: 2, quota: 4 } })
    }
    // Bluesky's settings are not a channel's, and a quota that is not a count is none.
    expect(
      toSourceState({
        id: 'youtube',
        enabled: true,
        config: {
          did: 'did:plc:testownertestownertest22',
          handle: 'a.b',
          name: 'x',
          cutoff: null,
          defaultLang: 'tr',
        },
        lastResult: { ranAt: 'x', quota: -1 },
      })
    ).toMatchObject({
      settings: null,
      lastResult: expect.not.objectContaining({ quota: expect.anything() }),
    })
  })

  it('reads what the lookup answered, and never more', () => {
    expect(
      toChannelLookup({
        ok: true,
        channelId: 'UCfixturechannelmcanvar1',
        name: 'Mevlüt Canvar',
        handle: '@mcanvar',
        reason: null,
        error: null,
      })
    ).toEqual({
      ok: true,
      channel: { channelId: 'UCfixturechannelmcanvar1', name: 'Mevlüt Canvar', handle: '@mcanvar' },
    })
    expect(toChannelLookup({ ok: false, reason: 'no-key', error: 'No key.' })).toEqual({
      ok: false,
      reason: 'no-key',
      error: 'No key.',
    })
    expect(toChannelLookup({ ok: false, reason: 'odd' })).toEqual({
      ok: false,
      reason: 'failed',
      error: 'The lookup gave no answer. Try again.',
    })
    expect(toChannelLookup(null)).toMatchObject({ ok: false, reason: 'failed' })
  })
})
