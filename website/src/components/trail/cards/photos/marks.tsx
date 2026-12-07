interface IconProps {
  className?: string
}

/** The Google Photos pinwheel, redrawn. */
export function Pinwheel({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path fill="#ea4335" d="M12 12V1a5.5 5.5 0 0 0 0 11z" />
      <path fill="#4285f4" d="M12 12h11a5.5 5.5 0 0 0-11 0z" />
      <path fill="#34a853" d="M12 12v11a5.5 5.5 0 0 0 0-11z" />
      <path fill="#fbbc04" d="M12 12H1a5.5 5.5 0 0 0 11 0z" />
    </svg>
  )
}

/** The pinwheel on a white disc, top right of a full-bleed photo. */
export function PinwheelBadge() {
  return (
    <span
      aria-hidden="true"
      className="absolute top-2.5 right-2.5 z-10 grid size-7 place-items-center rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.35)]"
    >
      <Pinwheel className="size-[1.05rem]" />
    </span>
  )
}

const outline = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

export function CameraIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path {...outline} d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
      <circle {...outline} cx="12" cy="13" r="3.2" />
    </svg>
  )
}

export function CloseIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
      />
    </svg>
  )
}

export function ChevronIcon({ className, direction }: IconProps & { direction: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d={
          direction === 'left'
            ? 'M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z'
            : 'M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z'
        }
      />
    </svg>
  )
}
