import type { SVGProps } from 'react'

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'>

/** The Bluesky butterfly, as Bluesky publishes it. */
export function Butterfly(props: IconProps) {
  return (
    <svg viewBox="0 0 600 530" fill="currentColor" aria-hidden="true" focusable="false" {...props}>
      <path d="m135.72 44.03c66.496 49.921 138.02 151.14 164.28 205.46 26.262-54.316 97.782-155.54 164.28-205.46 47.98-36.021 125.72-63.892 125.72 24.795 0 17.712-10.155 148.79-16.111 170.07-20.703 73.984-96.144 92.854-163.25 81.433 117.3 19.964 147.14 86.092 82.697 152.22-122.39 125.59-175.91-31.511-189.63-71.766-2.514-7.3797-3.6904-10.832-3.7077-7.8964-0.0174-2.9357-1.1937 0.51669-3.7077 7.8964-13.714 40.255-67.233 197.36-189.63 71.766-64.444-66.128-34.605-132.26 82.697-152.22-67.108 11.421-142.55-7.4491-163.25-81.433-5.9562-21.282-16.111-152.36-16.111-170.07 0-88.687 77.742-60.816 125.72-24.795z" />
    </svg>
  )
}

/* Action icons in Bluesky's outline style: 2px strokes, rounded joins, on a 24px grid. */
function Outline({ d, ...props }: IconProps & { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d={d} />
    </svg>
  )
}

export function ReplyIcon(props: IconProps) {
  return (
    <Outline
      d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-6.5L7 21.2V18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"
      {...props}
    />
  )
}

export function RepostIcon(props: IconProps) {
  return (
    <Outline
      d="M3.5 11V8.5a2.5 2.5 0 0 1 2.5-2.5h14m-3-3 3 3-3 3m3.5 4v2.5a2.5 2.5 0 0 1-2.5 2.5H4m3 3-3-3 3-3"
      {...props}
    />
  )
}

export function LikeIcon(props: IconProps) {
  return (
    <Outline
      d="M12 20.5C7 17.2 3 13.9 3 9.4 3 6.9 4.9 5 7.4 5c1.9 0 3.5 1 4.6 2.6C13.1 6 14.7 5 16.6 5 19.1 5 21 6.9 21 9.4c0 4.5-4 7.8-9 11.1Z"
      {...props}
    />
  )
}

export function GlobeIcon(props: IconProps) {
  return (
    <Outline
      d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"
      {...props}
    />
  )
}

/** The play mark on a video's still frame, filled like Bluesky's. */
export function PlayIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" {...props}>
      <path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l11.6-7.2a1 1 0 0 0 0-1.72L8.5 3.94A1 1 0 0 0 7 4.8Z" />
    </svg>
  )
}
