interface IconProps {
  className?: string
}

/** The YouTube Shorts mark: the red "S" with a play triangle. */
export function ShortsMark({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        className="fill-yt-red"
        d="m18.931 9.99-1.441-.601 1.717-.913a4.48 4.48 0 0 0 1.874-6.078 4.506 4.506 0 0 0-6.09-1.874L4.792 5.929a4.504 4.504 0 0 0-2.402 4.193 4.521 4.521 0 0 0 2.666 3.904c.036.012 1.442.6 1.442.6l-1.706.901a4.51 4.51 0 0 0-2.369 3.967A4.528 4.528 0 0 0 6.93 24c.725 0 1.437-.174 2.08-.508l10.21-5.406a4.494 4.494 0 0 0 2.39-4.192 4.525 4.525 0 0 0-2.678-3.904Z"
      />
      <path fill="#fff" d="M9.6 15.2V8.8l6 3.2z" />
    </svg>
  )
}

/** The YouTube mark: the red rounded play button. */
export function YouTubeMark({ className }: IconProps) {
  return (
    <svg viewBox="0 0 28 20" aria-hidden="true" className={className}>
      <path
        className="fill-yt-red"
        d="M27.4 3.1A3.5 3.5 0 0 0 24.9.6C22.7 0 14 0 14 0S5.3 0 3.1.6A3.5 3.5 0 0 0 .6 3.1C0 5.3 0 10 0 10s0 4.7.6 6.9a3.5 3.5 0 0 0 2.5 2.5C5.3 20 14 20 14 20s8.7 0 10.9-.6a3.5 3.5 0 0 0 2.5-2.5C28 14.7 28 10 28 10s0-4.7-.6-6.9Z"
      />
      <path fill="#fff" d="m11.2 14.3 7.3-4.3-7.3-4.3z" />
    </svg>
  )
}

const stroked = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const

export function PlayIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        d="M8 5.2v13.6L18.6 12z"
      />
    </svg>
  )
}

export function VolumeIcon({ className }: IconProps) {
  return (
    <svg {...stroked} className={className}>
      <path fill="currentColor" d="M4 9.5v5h3.4l4.6 4V5.5l-4.6 4z" />
      <path d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8" />
    </svg>
  )
}

export function MoreIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <circle cx="12" cy="5.5" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="12" cy="18.5" r="1.7" />
    </svg>
  )
}

const THUMB =
  'M7.5 10.5 11 4.4a1.7 1.7 0 0 1 3.1 1.3L13.2 9.5h5.3a2 2 0 0 1 2 2.4l-1.3 6.5a2 2 0 0 1-2 1.6H7.5zM7.5 10.5H4.5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h3'

export function LikeIcon({ className }: IconProps) {
  return (
    <svg {...stroked} className={className}>
      <path d={THUMB} />
    </svg>
  )
}

/** The like thumb turned over, as YouTube draws it. */
export function DislikeIcon({ className }: IconProps) {
  return (
    <svg {...stroked} className={className}>
      <path d={THUMB} transform="rotate(180 12 12)" />
    </svg>
  )
}

export function CommentIcon({ className }: IconProps) {
  return (
    <svg {...stroked} className={className}>
      <path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v14.5l-3.5-3.5H5A1.5 1.5 0 0 1 3.5 15.5V6A1.5 1.5 0 0 1 5 4.5z" />
    </svg>
  )
}

export function ShareIcon({ className }: IconProps) {
  return (
    <svg {...stroked} className={className}>
      <path d="M13.5 5.5 20.5 12l-7 6.5v-3.8c-4.6 0-7.7 1.3-10 4.3.6-5.3 3.8-8.8 10-9.4z" />
    </svg>
  )
}
