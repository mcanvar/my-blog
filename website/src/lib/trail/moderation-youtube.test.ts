import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import type { StoredYouTubePayload } from './entry'
import { publicEntry, type TrailItem } from './item'
import { checkTrailItemChange } from './moderation'
import { frameUrl } from './sources/youtube/urls'

/* The owner's correction of Short or video: the one thing he may change in a payload. */

const NOW = new Date('2026-12-10T12:00:00.000Z')
const items = buildFixtureTrail(defaultSettings)
const item = (id: string) => structuredClone(items.find((i) => i.id === id)!)
const payloadOf = (of: TrailItem) => of.entry.payload as StoredYouTubePayload
const thumbCopy = {
  src: '/media/trail/youtube/2025/shortCopied-thumbnail-rs-1280x720.webp',
  width: 1280,
  height: 720,
}

describe('correcting Short or video', () => {
  it('makes a video a Short: its frame, its link and a size the Short’s card comes in', () => {
    const video = item('youtube:videoRemote') // pending, 2x1
    const change = checkTrailItemChange(video, { kind: 'short' }, NOW)
    expect(change.ok).toBe(true)
    if (!change.ok) return
    expect(change.patch).toEqual({ kind: 'short', size: '2x2' })
    expect(change.item.entry).toMatchObject({
      href: 'https://www.youtube.com/shorts/videoRemote',
      size: '2x2',
      payload: { kind: 'short', frame: { src: frameUrl('videoRemote'), alt: '' } },
    })
    // Everything else of the payload is as YouTube said it.
    const { kind: _k, frame: _f, ...rest } = payloadOf(change.item)
    const { kind: _k2, frame: _f2, ...before } = payloadOf(video)
    expect(rest).toEqual(before)
    // A size the Short's card does not come in is refused; one it does is taken.
    expect(checkTrailItemChange(video, { kind: 'short', size: '2x1' }, NOW)).toEqual({
      ok: false,
      reasons: ['This card does not come in that size; it allows 2x2, 1x2.'],
    })
    expect(checkTrailItemChange(video, { kind: 'short', size: '1x2' }, NOW)).toMatchObject({
      ok: true,
      patch: { kind: 'short', size: '1x2' },
    })
  })

  it('makes a Short a video, without a frame, at the size it had when the video’s card has it', () => {
    const short = item('youtube:shortRemote') // pending, 2x2
    const change = checkTrailItemChange(short, { kind: 'video' }, NOW)
    expect(change).toMatchObject({
      ok: true,
      patch: { kind: 'video' },
      item: {
        entry: {
          href: 'https://www.youtube.com/watch?v=shortRemote',
          size: '2x2',
          payload: { kind: 'video', frame: null },
        },
      },
    })
  })

  it('changes nothing when the kind is the one stored, and nothing but a YouTube item', () => {
    const short = item('youtube:shortRemote')
    const same = checkTrailItemChange(short, { kind: 'short' }, NOW)
    expect(same.ok && same.patch).toEqual({})
    expect(same.ok && same.item.entry).toEqual(short.entry)
    const post = item('bluesky:3m7eremoteim2')
    expect(checkTrailItemChange(post, { kind: 'video' }, NOW)).toEqual({
      ok: false,
      reasons: ['Only a YouTube item is a Short or a video.'],
    })
    expect(checkTrailItemChange(short, { kind: 'square' as never }, NOW)).toEqual({
      ok: false,
      reasons: ['A YouTube item is a Short or a video.'],
    })
  })

  it('keeps an approved item on its trail: the new card’s picture must be copied with it', () => {
    const short = item('youtube:shortCopied') // approved on the English trail, frame copied
    expect(publicEntry(short, 'en')).not.toBeNull()
    expect(checkTrailItemChange(short, { kind: 'video' }, NOW)).toEqual({
      ok: false,
      reasons: [
        "Not copied to the site yet: the video's thumbnail. Copy it from YouTube, then approve.",
      ],
    })
    const change = checkTrailItemChange(
      short,
      { kind: 'video', copies: { 'shortCopied/thumbnail': thumbCopy } },
      NOW
    )
    expect(change.ok).toBe(true)
    if (!change.ok) return
    const entry = publicEntry(change.item, 'en')
    expect(entry?.source === 'youtube' && entry.payload).toMatchObject({
      kind: 'video',
      thumbnail: { src: thumbCopy.src, width: 1280, height: 720 },
    })
  })

  it('records a copy of the other card’s picture only with the change that needs it', () => {
    const short = item('youtube:shortCopied')
    expect(
      checkTrailItemChange(short, { copies: { 'shortCopied/thumbnail': thumbCopy } }, NOW)
    ).toEqual({ ok: false, reasons: ['A copy is of an image this item does not have.'] })
  })
})
