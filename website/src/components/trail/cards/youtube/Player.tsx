'use client'

import { useTranslations } from 'next-intl'
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { ExternalIcon, XIcon } from '@/components/icons'
import type { YouTubeEntry } from '@/lib/trail'
import { playerUrl, videoUrl } from '@/lib/trail/youtube-links'
import type { Locale } from '@/lib/types'
import { interfaceLang } from '../label'
import { PreviewContext } from '../preview-context'
import { YouTubeMark } from './icons'

/*
 * YouTube's player, loaded only when the visitor asks for it: until then the card shows the
 * site's own copy of the picture and nothing is requested from YouTube or Google. One player
 * plays at a time; opening another closes it.
 */

let playing: string | null = null
const listeners = new Set<() => void>()
const players = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  current: () => playing,
  set(id: string | null) {
    playing = id
    listeners.forEach((listener) => listener())
  },
}

export interface Player {
  /** False in the admin's previews: the card links to YouTube there and never plays. */
  enabled: boolean
  playing: boolean
  open: () => void
  close: () => void
  /** True once after the visitor closed the player: focus goes back to what opened it. */
  takeFocusBack: () => boolean
}

/** Whether this card's player is open, and the means to open and close it. */
export function usePlayer(): Player {
  const preview = useContext(PreviewContext)
  const id = useId()
  const open = useSyncExternalStore(
    players.subscribe,
    () => players.current() === id,
    () => false
  )
  const focusBack = useRef(false)

  // The card is gone (the trail re-rendered): nothing may keep playing unseen.
  useEffect(
    () => () => {
      if (players.current() === id) players.set(null)
    },
    [id]
  )

  return {
    enabled: !preview,
    playing: open && !preview,
    open: useCallback(() => players.set(id), [id]),
    close: useCallback(() => {
      if (players.current() !== id) return
      focusBack.current = true
      players.set(null)
    }, [id]),
    takeFocusBack: useCallback(() => {
      const back = focusBack.current
      focusBack.current = false
      return back
    }, []),
  }
}

interface PlayButtonProps {
  entry: YouTubeEntry
  locale: Locale
  player: Player
}

/**
 * The card's one control before it plays: a stretched button under the content (the shell's
 * `ext-card-action`) that says what it does and where the video comes from. Out of reach while
 * the player is open, and focused again when the visitor closes it; nothing in the previews.
 */
export function PlayButton({ entry, locale, player }: PlayButtonProps) {
  const t = useTranslations('Cards.youtube')
  const button = useRef<HTMLButtonElement>(null)
  const { playing, takeFocusBack } = player

  useEffect(() => {
    if (!playing && takeFocusBack()) button.current?.focus({ preventScroll: true })
  }, [playing, takeFocusBack])

  if (!player.enabled) return null
  return (
    <button
      ref={button}
      type="button"
      onClick={player.open}
      inert={playing}
      className="ext-card-action cursor-pointer"
    >
      <span className="sr-only" lang={interfaceLang(entry, locale)}>
        {t('play', { title: entry.payload.title })}
      </span>
    </button>
  )
}

const CONTROL =
  'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-yt-chip text-sm font-medium text-yt-ink transition-colors hover:bg-yt-dim/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yt-ink'

interface PlayerFrameProps {
  entry: YouTubeEntry
  locale: Locale
  player: Player
}

/**
 * YouTube's player in the card's place, over all of it, so nothing moves: a bar along the top
 * with the way back to the card and the way to YouTube, and the player under it, which nothing
 * covers and which is never smaller than YouTube's 200 by 200 pixels on the trail. Focus goes
 * into the player, and Tab goes on from it to the bar; Escape on the bar closes it. It starts
 * playing at once after the click, unless the visitor asks for reduced motion.
 */
export function PlayerFrame({ entry, locale, player }: PlayerFrameProps) {
  const t = useTranslations('Cards.youtube')
  const frame = useRef<HTMLIFrameElement>(null)
  const { videoId, kind, title } = entry.payload
  const lang = interfaceLang(entry, locale)
  const [src] = useState(() =>
    playerUrl(videoId, {
      autoplay: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      lang: locale,
    })
  )

  useEffect(() => {
    frame.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-20 flex flex-col bg-yt-bg font-yt text-yt-ink"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        player.close()
      }}
    >
      <div className="relative min-h-0 flex-1 bg-black">
        <iframe
          ref={frame}
          src={src}
          title={t('player', { title })}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 size-full border-0"
        />
      </div>
      <div lang={lang} className="order-first flex items-center gap-1.5 p-2 pl-3">
        <YouTubeMark className="mr-auto w-7 shrink-0" />
        <a
          href={videoUrl(kind, videoId)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('open')}
          className={`${CONTROL} px-3`}
        >
          YouTube
          <ExternalIcon size={14} />
        </a>
        <button
          type="button"
          onClick={player.close}
          aria-label={t('close')}
          className={`${CONTROL} w-8 justify-center`}
        >
          <XIcon size={18} />
        </button>
      </div>
    </div>
  )
}
