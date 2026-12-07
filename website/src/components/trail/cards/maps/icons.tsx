import type { ReactNode } from 'react'
import { filledStars } from './format'

/** Google Maps' red pin, for the white badge in the corner. */
export function MapsMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <path
        fill="#ea4335"
        d="M12 1.5A7.5 7.5 0 0 0 4.5 9c0 5.6 7.5 13.5 7.5 13.5S19.5 14.6 19.5 9A7.5 7.5 0 0 0 12 1.5z"
      />
      <circle cx="12" cy="9" r="2.8" fill="#b31412" />
    </svg>
  )
}

/** The pin standing on the drawn map; its tip marks the place. */
export function MapPin({ className }: { className?: string }) {
  return (
    <svg viewBox="-0.5 -0.5 21 32" aria-hidden="true" focusable="false" className={className}>
      <path
        d="M10 31c-1-8-10-12-10-21a10 10 0 0 1 20 0c0 9-9 13-10 21z"
        fill="#ea4335"
        stroke="#b31412"
        strokeWidth="0.7"
      />
      <circle cx="10" cy="10" r="3.6" fill="#b31412" />
    </svg>
  )
}

const STAR =
  'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z'
const STAR_STEP = 22

/** Five stars, the first `rating` of them filled. Drawn, not typed: the yellow is no text colour. */
export function Stars({ rating, className }: { rating: number; className?: string }) {
  const filled = filledStars(rating)
  return (
    <svg
      viewBox={`1 1 ${STAR_STEP * 4 + 22} 21`}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <path
          key={i}
          d={STAR}
          transform={i ? `translate(${i * STAR_STEP} 0)` : undefined}
          className={i < filled ? 'fill-g-star' : 'fill-g-star-off'}
        />
      ))}
    </svg>
  )
}

function Glyph({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  )
}

export function ThumbUpIcon({ className }: { className?: string }) {
  return (
    <Glyph className={className}>
      <path d="M7.5 10.5V20H4a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1zm0 0 4-7.2a2.3 2.3 0 0 1 3.1 2.4l-.6 3.8h5.2a2 2 0 0 1 2 2.4l-1.3 6.9a2 2 0 0 1-2 1.7H7.5" />
    </Glyph>
  )
}

export function ShareIcon({ className }: { className?: string }) {
  return (
    <Glyph className={className}>
      <circle cx="18" cy="5.5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="18.5" r="2.5" />
      <path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1" />
    </Glyph>
  )
}
