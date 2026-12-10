import type { YouTubeKind } from './entry'

/*
 * Where a YouTube item's links and player go. The public cards use these, so nothing here names
 * YouTube's image hosts (see `sources/youtube/urls.ts` for those).
 */

/** The origin of YouTube's player in its privacy-enhanced mode, the only one the site frames. */
export const PLAYER_ORIGIN = 'https://www.youtube-nocookie.com'

/** The video on YouTube: a Short in the Shorts player, a video on its watch page. */
export function videoUrl(kind: YouTubeKind, id: string): string {
  return kind === 'short'
    ? `https://www.youtube.com/shorts/${id}`
    : `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`
}

/**
 * YouTube's player for the video, in the visitor's language. It starts playing at once only when
 * `autoplay` (after the visitor's click, and not when they ask for reduced motion).
 */
export function playerUrl(id: string, { autoplay, lang }: { autoplay: boolean; lang: string }) {
  const params = new URLSearchParams({
    autoplay: autoplay ? '1' : '0',
    playsinline: '1',
    rel: '0',
    hl: lang,
  })
  return `${PLAYER_ORIGIN}/embed/${encodeURIComponent(id)}?${params}`
}
