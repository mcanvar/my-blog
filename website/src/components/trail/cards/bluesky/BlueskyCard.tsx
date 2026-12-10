import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { formatCount, formatDayMonth } from '@/lib/format'
import type { BlueskyEntry, BlueskyPayload, CardSize, TrailAuthor } from '@/lib/trail'
import type { Locale } from '@/lib/types'
import { interfaceLang } from '../label'
import { TrailAvatar, TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'
import { formatQuoteDate } from './format'
import { Butterfly, GlobeIcon, LikeIcon, PlayIcon, ReplyIcon, RepostIcon } from './icons'
import { imageGrid, imageTile, mediaSizes } from './layout'
import { segmentText } from './text'

type Ui = Locale | undefined

/**
 * A Bluesky post as bsky.app draws it: author, text with its links, mentions and hashtags, then
 * images, a video's still frame or a link card, a quoted post, a thread hint, and the counts.
 * Layout per size lives in `bluesky.css`, keyed by what the post holds.
 */
export function BlueskyCard({
  entry,
  size,
  locale,
  mediaBaseUrl,
  priority,
}: ExternalCardProps<BlueskyEntry>) {
  const t = useTranslations('Cards.bluesky')
  const { author, text, facets, images, external, quote, threadMore, stats } = entry.payload
  // Stored before videos were read, a payload has none.
  const video = entry.payload.video ?? null
  const ui = interfaceLang(entry, locale)
  const link = images.length > 0 || video ? null : external
  const media = images.length > 0 ? 'images' : video ? 'video' : link?.thumb ? 'link' : undefined
  const hasText = text.trim() !== ''
  const besideMedia = hasText || quote !== null

  return (
    <div
      className="bs flex min-h-0 flex-1 flex-col gap-2 bg-bsky-bg p-3.5 font-bsky text-bsky-ink"
      data-media={media}
      data-link={link && !link.thumb ? linkParts(link) : undefined}
      data-quote={quote ? '' : undefined}
      data-thread={threadMore > 0 ? '' : undefined}
      data-split={(link || media) && besideMedia ? '' : undefined}
    >
      <Header author={author} mediaBaseUrl={mediaBaseUrl} />
      <div className="bs-body">
        {hasText && (
          <p
            className={`bs-text leading-[1.35] wrap-anywhere whitespace-pre-line ${
              media ? 'text-[0.9375rem]' : 'text-xl at-1x1:text-[0.9375rem] at-2x1:text-[0.9375rem]'
            }`}
          >
            {segmentText(text, facets).map((segment, i) =>
              segment.kind ? (
                <span key={i} className="text-bsky-link">
                  {segment.text}
                </span>
              ) : (
                segment.text
              )
            )}
          </p>
        )}
        {images.length > 0 && (
          <Images
            images={images}
            size={size}
            ui={ui}
            altBadge={t('alt')}
            mediaBaseUrl={mediaBaseUrl}
            priority={priority}
          />
        )}
        {video && (
          <Video
            still={video.still}
            size={size}
            label={video.still.alt.trim() ? t('videoAlt', { alt: video.still.alt }) : t('video')}
            mediaBaseUrl={mediaBaseUrl}
            priority={priority}
          />
        )}
        {link && (
          <LinkCard link={link} size={size} mediaBaseUrl={mediaBaseUrl} priority={priority} />
        )}
        {quote && (
          <Quote
            quote={quote}
            date={formatQuoteDate(quote.occurredAt, entry.occurredAt, locale)}
            label={t('quote')}
            ui={ui}
            mediaBaseUrl={mediaBaseUrl}
          />
        )}
        {threadMore > 0 && (
          <p className="bs-thread truncate text-[0.8125rem] leading-5 text-bsky-link" lang={ui}>
            <span aria-hidden="true">{t('thread', { count: threadMore })}</span>
            <span className="sr-only">{t('threadMore', { count: threadMore })}</span>
          </p>
        )}
      </div>
      <div
        className="flex h-5 shrink-0 flex-wrap content-start items-center gap-x-2 overflow-hidden text-[0.8125rem] leading-5 text-bsky-dim"
        lang={ui}
      >
        <Stat icon={<ReplyIcon className="size-4" />} count={stats.replies} locale={locale}>
          {t('replies', { count: stats.replies })}
        </Stat>
        <Stat icon={<RepostIcon className="size-4" />} count={stats.reposts} locale={locale}>
          {t('reposts', { count: stats.reposts })}
        </Stat>
        <Stat icon={<LikeIcon className="size-4" />} count={stats.likes} locale={locale}>
          {t('likes', { count: stats.likes })}
        </Stat>
        <time dateTime={entry.occurredAt} className="ml-auto whitespace-nowrap">
          {formatDayMonth(entry.occurredAt, locale)}
        </time>
      </div>
    </div>
  )
}

/** What a link card without a thumbnail shows besides its domain, for the text's clamp. */
function linkParts({ title, description }: NonNullable<BlueskyPayload['external']>): string {
  return [title.trim() && 'title', description.trim() && 'description'].filter(Boolean).join(' ')
}

function Header({ author, mediaBaseUrl }: { author: TrailAuthor; mediaBaseUrl?: string }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <TrailAvatar src={author.avatar} size={36} mediaBaseUrl={mediaBaseUrl} />
      <p className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate text-sm font-semibold">{author.name}</span>
        <span className="truncate text-[0.8125rem] text-bsky-dim">@{author.handle}</span>
      </p>
      <Butterfly className="size-5 shrink-0 self-start text-bsky-blue" />
    </div>
  )
}

/** An icon with its count; a zero count shows the icon alone, as on Bluesky. */
function Stat({
  icon,
  count,
  locale,
  children,
}: {
  icon: ReactNode
  count: number
  locale: Locale
  /** The count with its meaning, for screen readers. */
  children: string
}) {
  return (
    <span className="inline-flex items-center gap-1">
      {icon}
      {count > 0 && (
        <>
          <span aria-hidden="true">{formatCount(count, locale)}</span>
          <span className="sr-only">{children}</span>
        </>
      )}
    </span>
  )
}

function Images({
  images,
  size,
  ui,
  altBadge,
  mediaBaseUrl,
  priority,
}: {
  images: BlueskyPayload['images']
  size: CardSize
  ui: Ui
  altBadge: string
  mediaBaseUrl?: string
  priority?: boolean
}) {
  const shown = images.slice(0, 4)
  const sizes = mediaSizes(size, shown.length)
  return (
    <div className={`bs-media grid gap-1 ${imageGrid(shown.length)}`}>
      {shown.map((image, i) => (
        <div
          key={i}
          className={`relative min-h-0 min-w-0 overflow-hidden border border-bsky-line ${imageTile(shown.length, i)}`}
        >
          <TrailImage
            image={image}
            mediaBaseUrl={mediaBaseUrl}
            fill
            sizes={sizes}
            priority={priority && i === 0}
            className="bs-zoom object-cover"
          />
          {image.alt.trim() !== '' && (
            <span
              aria-hidden="true"
              lang={ui}
              className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1 py-0.5 text-[0.625rem] leading-none font-semibold tracking-wide text-white"
            >
              {altBadge}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

/** A video as Bluesky's feed shows it before it plays: the still frame under a play mark. */
function Video({
  still,
  size,
  label,
  mediaBaseUrl,
  priority,
}: {
  still: NonNullable<BlueskyPayload['video']>['still']
  size: CardSize
  /** "Video", with its alt text when it has one: the still's alt. */
  label: string
  mediaBaseUrl?: string
  priority?: boolean
}) {
  return (
    <div className="bs-media relative overflow-hidden rounded-xl border border-bsky-line bg-black">
      <TrailImage
        image={{ ...still, alt: label }}
        mediaBaseUrl={mediaBaseUrl}
        fill
        sizes={mediaSizes(size, 1)}
        priority={priority}
        className="bs-zoom object-cover"
      />
      {/* As Bluesky draws it: a disc of the theme's background over the frame. */}
      <span
        aria-hidden="true"
        className="absolute top-1/2 left-1/2 flex size-13 -translate-1/2 items-center justify-center rounded-full bg-bsky-bg/70 text-bsky-ink shadow-lg"
      >
        <PlayIcon className="ml-0.5 size-7" />
      </span>
    </div>
  )
}

function LinkCard({
  link,
  size,
  mediaBaseUrl,
  priority,
}: {
  link: NonNullable<BlueskyPayload['external']>
  size: CardSize
  mediaBaseUrl?: string
  priority?: boolean
}) {
  const { thumb, title, description, domain } = link
  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-bsky-line ${
        thumb ? 'bs-media bs-card' : 'bs-link'
      }`}
    >
      {thumb && (
        <div className="relative min-h-10 flex-1 overflow-hidden border-b border-bsky-line">
          <TrailImage
            image={thumb}
            mediaBaseUrl={mediaBaseUrl}
            fill
            sizes={mediaSizes(size, 1)}
            priority={priority}
            className="bs-zoom object-cover"
          />
        </div>
      )}
      <div className="flex shrink-0 flex-col gap-1 px-2.5 py-2 text-[0.8125rem] leading-[1.0625rem]">
        {title.trim() !== '' && <p className="line-clamp-2 font-semibold wrap-anywhere">{title}</p>}
        {description.trim() !== '' && <p className="bs-desc wrap-anywhere">{description}</p>}
        <p className="flex min-w-0 items-center gap-1 text-xs leading-4 text-bsky-dim">
          <GlobeIcon className="size-3 shrink-0" />
          <span className="truncate">{domain}</span>
        </p>
      </div>
    </div>
  )
}

function Quote({
  quote,
  date,
  label,
  ui,
  mediaBaseUrl,
}: {
  quote: NonNullable<BlueskyPayload['quote']>
  date: string
  /** "Quoted post:", for screen readers. */
  label: string
  ui: Ui
  mediaBaseUrl?: string
}) {
  return (
    <figure className="bs-quote @container flex flex-col gap-1 rounded-xl border border-bsky-line px-2.5 py-2 text-[0.8125rem] leading-[1.0625rem]">
      <figcaption className="flex h-[1.0625rem] min-w-0 items-center gap-1.5 whitespace-nowrap">
        <span className="sr-only" lang={ui}>
          {label}
        </span>
        <TrailAvatar src={quote.author.avatar} size={16} mediaBaseUrl={mediaBaseUrl} />
        <span className="max-w-[calc(100%-6rem)] shrink-0 truncate font-semibold">
          {quote.author.name}
        </span>
        <span className="hidden min-w-0 truncate text-bsky-dim @min-[16rem]:block">
          @{quote.author.handle}
        </span>
        <span className="shrink-0 text-bsky-dim" lang={ui}>
          <span aria-hidden="true">· </span>
          <time dateTime={quote.occurredAt}>{date}</time>
        </span>
      </figcaption>
      {quote.text.trim() !== '' && (
        <blockquote className="bs-quote-text wrap-anywhere whitespace-pre-line">
          {quote.text}
        </blockquote>
      )}
    </figure>
  )
}
