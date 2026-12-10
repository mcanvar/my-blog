import { describe, expect, it } from 'vitest'
import { playerUrl, videoUrl } from './youtube-links'

describe('YouTube links', () => {
  it('opens a Short in the Shorts player and a video on its watch page', () => {
    expect(videoUrl('short', 'aaaaaaaaaa1')).toBe('https://www.youtube.com/shorts/aaaaaaaaaa1')
    expect(videoUrl('video', 'aaaaaaaaaa1')).toBe('https://www.youtube.com/watch?v=aaaaaaaaaa1')
  })

  it('frames the privacy-enhanced player, in the visitor’s language, playing only when asked', () => {
    expect(playerUrl('aaaaaaaaaa1', { autoplay: true, lang: 'tr' })).toBe(
      'https://www.youtube-nocookie.com/embed/aaaaaaaaaa1?autoplay=1&playsinline=1&rel=0&hl=tr'
    )
    expect(playerUrl('aaaaaaaaaa1', { autoplay: false, lang: 'en' })).toBe(
      'https://www.youtube-nocookie.com/embed/aaaaaaaaaa1?autoplay=0&playsinline=1&rel=0&hl=en'
    )
  })
})
