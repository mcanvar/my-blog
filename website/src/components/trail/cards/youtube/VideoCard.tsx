'use client'

import { useTranslations } from 'next-intl'
import { formatCount, formatShortDate } from '@/lib/format'
import type { YouTubeEntry } from '@/lib/trail'
import { interfaceLang } from '../label'
import { TrailAvatar, TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'
import { DislikeIcon, LikeIcon, ShareIcon, YouTubeMark } from './icons'
import { PlayButton, PlayerFrame, usePlayer } from './Player'
import { durationParts, formatDuration } from './text'
import { Title } from './Title'

/** The thumbnail is the card's width, but beside the text at 2x1 and most of a phone. */
const THUMBNAIL_SIZES = '(min-width: 64rem) 38rem, (min-width: 48rem) 34rem, 88vw'

/**
 * An ordinary YouTube video, in YouTube's own idioms for a 16:9 video: the watch page under the
 * player on a phone, at 1x2 and at 2x2 (title, views and date, the channel, the description), a
 * search result at 2x1 (the thumbnail beside its text) and the home grid at 1x1 (the thumbnail
 * over the channel's avatar and the title). A click plays it on the site in YouTube's player, in
 * the thumbnail's place. The thumbnail, its duration badge, the subscribe pill and the action
 * chips are decoration; screen readers get the heading, the play control, the length, the views
 * and date, the channel and the description.
 */
export function VideoCard({
  entry,
  locale,
  mediaBaseUrl,
  priority,
}: ExternalCardProps<YouTubeEntry>) {
  const t = useTranslations('Cards.youtube')
  const player = usePlayer()
  const { title, description, channel, thumbnail, durationSeconds, stats } = entry.payload
  const lang = interfaceLang(entry, locale)
  const views =
    stats.views > 0
      ? t('views', { count: stats.views, views: formatCount(stats.views, locale) })
      : null
  const length = durationParts(durationSeconds)
    .map(({ unit, count }) => t(unit, { count }))
    .join(' ')

  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col gap-3 bg-yt-bg p-3 font-yt text-yt-ink at-1x1:gap-2.5 at-2x1:flex-row at-2x1:gap-3.5">
      <PlayButton entry={entry} locale={locale} player={player} />
      <div className="relative isolate aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-black at-2x1:w-1/2 at-2x1:self-start">
        {thumbnail && (
          <TrailImage
            image={{ ...thumbnail, alt: '' }}
            mediaBaseUrl={mediaBaseUrl}
            priority={priority}
            fill
            sizes={THUMBNAIL_SIZES}
            className="yt-poster object-cover"
          />
        )}
        <span
          aria-hidden="true"
          className="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1 py-px text-xs leading-4 font-medium text-white"
        >
          {formatDuration(durationSeconds)}
        </span>
      </div>
      <span
        aria-hidden="true"
        className="absolute top-5 right-5 grid h-6 w-8 place-items-center rounded-md bg-white shadow-[0_1px_3px_rgb(0_0_0/0.35)] at-2x1:top-3 at-2x1:right-3 at-2x1:bg-transparent at-2x1:shadow-none"
      >
        <YouTubeMark className="w-6" />
      </span>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 at-1x1:gap-0 at-2x1:gap-2">
        <div className="flex gap-3">
          <TrailAvatar
            src={channel.avatar}
            size={36}
            mediaBaseUrl={mediaBaseUrl}
            className="hidden at-1x1:block"
          />
          <div className="flex min-w-0 flex-col gap-1 at-1x1:gap-0.5">
            <p
              aria-hidden="true"
              className="line-clamp-3 text-lg leading-snug font-semibold at-1x1:line-clamp-2 at-1x1:text-base at-1x1:font-medium at-2x1:pr-8 at-2x1:text-base at-2x1:font-medium at-2x2:line-clamp-2 at-2x2:text-xl at-2x2:font-bold"
            >
              <Title title={title} />
            </p>
            <p className="hidden truncate text-sm text-yt-dim at-1x1:block">{channel.name}</p>
            <p lang={lang} className="text-sm leading-snug text-yt-dim at-2x1:text-xs">
              <span className="sr-only">{t('length', { length })}. </span>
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
          </div>
        </div>

        <div className="yt-description min-h-0 flex-1 at-1x1:hidden">
          {description && (
            <div className="rounded-xl bg-yt-chip p-3 text-sm leading-normal at-2x1:bg-transparent at-2x1:p-0 at-2x1:text-xs at-2x1:text-yt-dim">
              <p>{description}</p>
            </div>
          )}
        </div>

        <div className="flex min-w-0 items-center gap-3 at-1x1:hidden at-2x1:gap-2">
          <TrailAvatar
            src={channel.avatar}
            size={36}
            mediaBaseUrl={mediaBaseUrl}
            className="at-2x1:hidden"
          />
          <TrailAvatar
            src={channel.avatar}
            size={24}
            mediaBaseUrl={mediaBaseUrl}
            className="hidden at-2x1:block"
          />
          <p className="min-w-0 truncate font-medium at-2x1:text-xs at-2x1:text-yt-dim">
            {channel.name}
          </p>
          <span
            aria-hidden="true"
            lang={lang}
            className="ml-auto shrink-0 rounded-full bg-yt-ink px-3.5 py-2 text-sm leading-none font-medium text-yt-bg @max-[15rem]:hidden at-2x1:hidden"
          >
            {t('subscribe')}
          </span>
        </div>

        <div
          aria-hidden="true"
          lang={lang}
          className="flex gap-2 text-sm leading-none font-medium at-1x1:hidden at-2x1:hidden"
        >
          <span className="flex items-center rounded-full bg-yt-chip">
            <span className="flex items-center gap-1.5 py-2 pr-3 pl-3">
              <LikeIcon className="size-5" />
              {stats.likes > 0 && formatCount(stats.likes, locale)}
            </span>
            <span className="h-5 w-px bg-yt-dim/40" />
            <span className="px-3 py-2">
              <DislikeIcon className="size-5" />
            </span>
          </span>
          <span className="flex items-center gap-1.5 rounded-full bg-yt-chip px-3 py-2 @max-[15rem]:hidden">
            <ShareIcon className="size-5" />
            {t('share')}
          </span>
        </div>
      </div>
      {player.playing && <PlayerFrame entry={entry} locale={locale} player={player} />}
    </div>
  )
}
