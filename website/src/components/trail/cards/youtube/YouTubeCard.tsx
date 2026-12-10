'use client'

import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { formatCount, formatShortDate } from '@/lib/format'
import type { TrailImage as TrailImageData, YouTubeEntry } from '@/lib/trail'
import { interfaceLang } from '../label'
import { TrailAvatar, TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'
import {
  CommentIcon,
  DislikeIcon,
  LikeIcon,
  MoreIcon,
  PlayIcon,
  ShareIcon,
  ShortsMark,
  VolumeIcon,
} from './icons'
import { PlayButton, PlayerFrame, usePlayer } from './Player'
import { Title } from './Title'
import { VideoCard } from './VideoCard'

/** The frame is about this wide: the player at 2x2, the column otherwise, most of a phone. */
const POSTER_SIZES = {
  player: '(min-width: 48rem) 28rem, 76vw',
  column: '(min-width: 64rem) 19rem, (min-width: 48rem) 17rem, 76vw',
}

/** A Short in the Shorts card, an ordinary video in YouTube's card for a 16:9 video. */
export function YouTubeCard(props: ExternalCardProps<YouTubeEntry>) {
  return props.entry.payload.kind === 'video' ? <VideoCard {...props} /> : <ShortCard {...props} />
}

/**
 * A YouTube Short as its poster; a click plays it on the site in YouTube's player, in the
 * frame's place. Three looks from one markup: the mobile app on a phone (the poster fills the
 * card, everything over it), the desktop player at 2x2 (the frame with the action rail beside it)
 * and the Shorts shelf at 1x2 (the poster, then the title and views under it). Everything on the
 * frame and the rail is decoration; screen readers get the heading, the play control, then the
 * views, the date and the channel.
 */
function ShortCard({
  entry,
  size,
  locale,
  mediaBaseUrl,
  priority,
}: ExternalCardProps<YouTubeEntry>) {
  const t = useTranslations('Cards.youtube')
  const player = usePlayer()
  const { title, channel, frame, thumbnail, stats } = entry.payload
  const lang = interfaceLang(entry, locale)
  const count = (value: number) => (value > 0 ? formatCount(value, locale) : null)
  const views =
    stats.views > 0
      ? t('views', { count: stats.views, views: formatCount(stats.views, locale) })
      : null
  const picture = frame ?? thumbnail
  const sizes = size === '2x2' ? POSTER_SIZES.player : POSTER_SIZES.column

  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col bg-yt-bg font-yt text-yt-ink at-1x2:gap-2.5 at-1x2:px-2 at-1x2:pt-2 at-1x2:pb-3 at-2x2:flex-row at-2x2:gap-2.5 at-2x2:p-3">
      <PlayButton entry={entry} locale={locale} player={player} />
      <div className="yt-frame relative isolate min-h-0 flex-1 overflow-hidden bg-black text-white at-1x2:aspect-9/16 at-1x2:flex-auto at-1x2:rounded-xl at-2x2:aspect-9/16 at-2x2:h-full at-2x2:min-w-0 at-2x2:flex-initial at-2x2:rounded-xl">
        {picture && (
          <Poster
            image={picture}
            vertical={picture === frame}
            mediaBaseUrl={mediaBaseUrl}
            priority={priority}
            sizes={sizes}
          />
        )}
        <div aria-hidden="true" className="yt-scrim absolute inset-0 at-1x2:hidden" />

        <p
          aria-hidden="true"
          className="yt-shadow absolute top-3 left-3 flex items-center gap-1 text-lg leading-none font-bold tracking-tight at-1x2:hidden at-2x2:hidden"
        >
          <ShortsMark className="size-6" />
          {t('shorts')}
        </p>
        <div aria-hidden="true" className="absolute inset-x-2.5 top-2.5 hidden gap-1.5 at-2x2:flex">
          <Control>
            <PlayIcon className="size-[1.1rem]" />
          </Control>
          <Control>
            <VolumeIcon className="size-[1.1rem]" />
          </Control>
          <Control className="ml-auto">
            <MoreIcon className="size-[1.1rem]" />
          </Control>
        </div>
        <span
          aria-hidden="true"
          className="absolute top-2.5 right-2.5 hidden size-7 place-items-center rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.35)] at-1x2:grid"
        >
          <ShortsMark className="size-[1.05rem]" />
        </span>

        <div
          aria-hidden="true"
          className="yt-shadow absolute inset-x-3 bottom-4 flex flex-col gap-2 pr-12 text-sm leading-[1.3] at-1x2:hidden at-2x2:pr-0"
        >
          <p className="flex min-w-0 items-center gap-2 font-medium">
            <TrailAvatar src={channel.avatar} size={32} mediaBaseUrl={mediaBaseUrl} />
            <span className="truncate">{channel.handle}</span>
            <span
              lang={lang}
              className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs leading-none text-black [text-shadow:none] @max-[16.5rem]:hidden"
            >
              {t('subscribe')}
            </span>
          </p>
          <p className="line-clamp-2">
            <Title title={title} />
          </p>
        </div>

        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-white/30">
          <div className="h-full w-[36%] bg-yt-red" />
        </div>
      </div>

      <div
        aria-hidden="true"
        lang={lang}
        className="yt-rail absolute right-1.5 bottom-4 flex w-14 flex-col items-center gap-3.5 text-xs leading-none text-white at-1x2:hidden at-2x2:static at-2x2:w-auto at-2x2:min-w-13 at-2x2:flex-1 at-2x2:gap-3 at-2x2:text-yt-ink"
      >
        <p className="mb-auto hidden flex-col items-center gap-1 text-[0.6875rem] font-bold at-2x2:flex">
          <ShortsMark className="size-7" />
          {t('shorts')}
        </p>
        <RailAction label={count(stats.likes)}>
          <LikeIcon />
        </RailAction>
        <RailAction label={t('dislike')}>
          <DislikeIcon />
        </RailAction>
        <RailAction label={null}>
          <CommentIcon />
        </RailAction>
        <RailAction label={t('share')}>
          <ShareIcon />
        </RailAction>
      </div>

      <p
        aria-hidden="true"
        className="mx-1 hidden text-base leading-[1.35] font-medium at-1x2:line-clamp-3"
      >
        <Title title={title} />
      </p>
      <p
        lang={lang}
        className="sr-only at-1x2:not-sr-only at-1x2:mx-1 at-1x2:-mt-1.5 at-1x2:text-[0.8125rem] at-1x2:leading-snug at-1x2:text-yt-dim"
      >
        {views && (
          <>
            <span className="whitespace-nowrap">{views}</span>{' '}
            <span aria-hidden="true">·</span>{' '}
          </>
        )}
        <time dateTime={entry.occurredAt} className="whitespace-nowrap">
          {formatShortDate(entry.occurredAt, locale)}
        </time>
      </p>
      <p className="sr-only at-1x2:not-sr-only at-1x2:mx-1 at-1x2:mt-auto at-1x2:flex at-1x2:min-w-0 at-1x2:items-center at-1x2:gap-2 at-1x2:text-[0.8125rem] at-1x2:font-medium">
        <TrailAvatar
          src={channel.avatar}
          size={24}
          mediaBaseUrl={mediaBaseUrl}
          className="hidden at-1x2:block"
        />
        <span className="truncate">{channel.handle}</span>
      </p>
      {player.playing && <PlayerFrame entry={entry} locale={locale} player={player} />}
    </div>
  )
}

interface PosterProps {
  image: TrailImageData
  /** False for a 16:9 picture in the 9:16 frame: whole, on a blurred copy of itself. */
  vertical: boolean
  mediaBaseUrl?: string
  priority?: boolean
  sizes: string
}

/** The Short's picture, decorative: the heading and the play control say what it is. */
function Poster({ image, vertical, mediaBaseUrl, priority, sizes }: PosterProps) {
  const decorative = { ...image, alt: '' }
  if (vertical) {
    return (
      <TrailImage
        image={decorative}
        mediaBaseUrl={mediaBaseUrl}
        priority={priority}
        fill
        sizes={sizes}
        className="yt-poster object-cover"
      />
    )
  }
  return (
    <>
      <TrailImage
        image={decorative}
        mediaBaseUrl={mediaBaseUrl}
        fill
        sizes={sizes}
        className="scale-125 object-cover opacity-60 blur-xl"
      />
      <TrailImage
        image={decorative}
        mediaBaseUrl={mediaBaseUrl}
        priority={priority}
        fill
        sizes={sizes}
        className="yt-poster object-contain"
      />
    </>
  )
}

function Control({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <span className={`grid size-8 place-items-center rounded-full bg-black/35 ${className}`}>
      {children}
    </span>
  )
}

/** A rail button: white icons on a phone, round chips beside the player. */
function RailAction({ label, children }: { label: string | null; children: ReactNode }) {
  return (
    <span className="flex flex-col items-center gap-1.5 at-2x2:gap-1">
      <span className="grid place-items-center at-2x2:size-11 at-2x2:rounded-full at-2x2:bg-yt-chip [&>svg]:size-7 at-2x2:[&>svg]:size-[1.35rem]">
        {children}
      </span>
      {label && <span className="whitespace-nowrap">{label}</span>}
    </span>
  )
}
