import type { YouTubeKind } from '../../entry'
import { frameUrl, VIDEO_ID_PATTERN } from './urls'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * The payload as the card of `kind` draws it, for the owner's correction of Short or video: a
 * Short keeps its frame or gets YouTube's address for one (copied from there, or from the middle
 * of its thumbnail when YouTube has none), and a video has no frame. The payload itself when it is
 * of that kind already, or cannot be read.
 */
export function withKind<P>(payload: P, kind: YouTubeKind): P {
  if (!isRecord(payload) || payload.kind === kind) return payload
  const { videoId } = payload
  const frame =
    kind === 'video'
      ? null
      : isRecord(payload.frame)
        ? payload.frame
        : typeof videoId === 'string' && VIDEO_ID_PATTERN.test(videoId)
          ? { src: frameUrl(videoId), alt: '' }
          : null
  return { ...payload, kind, frame } as P
}
