import { titleParts } from './text'

/** A video's title with its hashtags set bolder, as YouTube shows them. */
export function Title({ title }: { title: string }) {
  return titleParts(title).map((part, i) =>
    part.hashtag ? (
      <span key={i} className="font-medium">
        {part.text}
      </span>
    ) : (
      part.text
    )
  )
}
