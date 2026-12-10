'use client'

import { useId, useState, useTransition } from 'react'
import {
  lookUpYouTubeAction,
  saveYouTubeSourceAction,
  syncYouTubeAction,
} from '@/app/admin/actions/sources'
import type { YouTubeChannel } from '@/lib/trail/sources/youtube/channel'
import type { YouTubeNote, YouTubeSkip } from '@/lib/trail/sources/youtube/videos'
import type { SourceState } from '@/lib/trail/sync/state'
import { LOCALES, type Locale } from '@/lib/types'
import { Field, inputClass, Toggle } from '../editor/fields'
import { SourceMark } from '../timeline/SourceMark'
import { fromField, section, SyncPanel, toField, type RunWords } from './SyncPanel'

const SKIPS: Record<YouTubeSkip, [string, string]> = {
  'before-cutoff': ['video from before the cut-off', 'videos from before the cut-off'],
  'other-channel': ['upload of another channel', 'uploads of other channels'],
  unavailable: [
    'upload YouTube no longer gives (private or deleted)',
    'uploads YouTube no longer gives (private or deleted)',
  ],
  'not-public': ['private or unlisted video', 'private or unlisted videos'],
  'not-ready': ['video still processing', 'videos still processing'],
  live: ['live stream', 'live streams'],
  upcoming: ['scheduled stream or premiere', 'scheduled streams or premieres'],
  'age-restricted': ['age-restricted video', 'age-restricted videos'],
  'made-for-kids': ['video made for kids', 'videos made for kids'],
  'not-embeddable': ['video other sites may not play', 'videos other sites may not play'],
}
const NOTES: Record<YouTubeNote, string> = {
  'kind-by-rule':
    'told Short or video by length and shape (YouTube’s list of Shorts did not reach them; correct one in the inbox)',
  'shorts-list-unavailable': 'times YouTube’s list of Shorts did not answer',
  'avatar-unusable': 'channel avatars at an address the site does not copy from',
}
const LANGUAGES: Record<Locale, string> = { tr: 'Turkish', en: 'English' }

/** A video's address on YouTube, when the reported address is one. */
function videoLink(uri: string | null): string | null {
  const match = uri && /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(uri)
  return match ? `https://www.youtube.com/watch?v=${match[1]}` : null
}

const WORDS: RunWords = {
  name: 'YouTube',
  item: ['video', 'videos'],
  skips: SKIPS,
  notes: NOTES,
  link: videoLink,
}

/** Connecting the YouTube channel, what comes in from it, and its last sync. */
export function YouTubeSource({ state }: { state: SourceState<'youtube'> }) {
  const saved = state.settings
  const ids = useId()
  const [query, setQuery] = useState(saved?.handle ?? '')
  const [channel, setChannel] = useState<YouTubeChannel | null>(
    saved ? { channelId: saved.channelId, handle: saved.handle, name: saved.name } : null
  )
  const [lookupError, setLookupError] = useState<{ error: string; noKey: boolean } | null>(null)
  const [cutoff, setCutoff] = useState(toField(saved?.cutoff))
  const [defaultLang, setDefaultLang] = useState<Locale>(saved?.defaultLang ?? 'tr')
  const [enabled, setEnabled] = useState(saved ? state.enabled : true)
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [looking, startLookup] = useTransition()
  const [saving, startSave] = useTransition()

  const typed = query.trim()
  const confirmed = !!channel && (typed === channel.handle || typed === channel.channelId)
  const changed =
    !saved ||
    saved.channelId !== channel?.channelId ||
    toField(saved.cutoff) !== cutoff ||
    saved.defaultLang !== defaultLang ||
    state.enabled !== enabled
  const saveBlocked = !confirmed
    ? 'Look up the channel first.'
    : !cutoff
      ? 'Choose a cut-off.'
      : null
  const syncBlocked = !saved
    ? 'Connect the channel first.'
    : !state.enabled
      ? 'Syncing is off: turn it on and save.'
      : null

  function lookUp() {
    setLookupError(null)
    startLookup(async () => {
      const result = await lookUpYouTubeAction(query)
      if (result.ok) {
        setChannel(result.channel)
        setQuery(result.channel.handle)
      } else setLookupError({ error: result.error, noKey: result.reason === 'no-key' })
    })
  }

  function save() {
    if (!channel || saveBlocked) return
    setSaveMessage(null)
    startSave(async () => {
      const result = await saveYouTubeSourceAction({
        enabled,
        settings: { ...channel, cutoff: fromField(cutoff), defaultLang },
      })
      setSaveMessage(result.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: result.error })
    })
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="flex max-w-5xl flex-col gap-4">
      <div className="flex items-center gap-2">
        <h2 id={`${ids}-title`} className="flex items-center gap-2 text-lg font-bold">
          <SourceMark source="youtube" className="size-5" />
          YouTube
        </h2>
        <span
          className={`rounded-full px-2 py-0.5 text-[0.7rem] font-semibold ${
            saved && state.enabled
              ? 'bg-[#dfe8dc] text-[#2f5130]'
              : 'bg-[#e8e7e2] text-nature-medium'
          }`}
        >
          {!saved ? 'Not connected' : state.enabled ? 'On' : 'Off'}
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <form
          className={section}
          aria-labelledby={`${ids}-channel`}
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <h3 id={`${ids}-channel`} className="font-semibold">
            Channel
          </h3>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-query`} className="text-xs font-semibold text-nature-medium">
              Channel address, handle or id
            </label>
            <div className="flex gap-2">
              <input
                id={`${ids}-query`}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    lookUp()
                  }
                }}
                placeholder="https://www.youtube.com/@name"
                autoComplete="off"
                spellCheck={false}
                aria-describedby={`${ids}-query-hint`}
                aria-invalid={lookupError ? true : undefined}
                className={inputClass}
              />
              <button
                type="button"
                className="btn-outline shrink-0"
                onClick={lookUp}
                disabled={looking || !typed}
              >
                {looking ? 'Looking up…' : 'Look up'}
              </button>
            </div>
            <p
              id={`${ids}-query-hint`}
              className={`text-xs ${lookupError ? 'text-[#a65151]' : 'text-fern'}`}
            >
              {lookupError?.noKey
                ? 'The site has no YouTube API key yet.'
                : (lookupError?.error ??
                  'The sync function, which holds the API key, asks YouTube whose channel this is; the site syncs it by its id.')}
            </p>
            {lookupError?.noKey && (
              <div className="mt-1 rounded-lg border border-[#ecdcdc] bg-[#fbf3f3] px-3 py-2 text-xs text-[#6b2d2d]">
                <p className="font-semibold">To set the key:</p>
                <ol className="mt-1 list-decimal pl-4">
                  <li>
                    In Google Cloud, enable the YouTube Data API v3 and create an API key limited to
                    it.
                  </li>
                  <li>
                    In the Amplify console, Hosting → Secrets, add it as{' '}
                    <code className="font-mono">YOUTUBE_API_KEY</code>.
                  </li>
                  <li>Look up the channel again in a minute or two; no deploy is needed.</li>
                </ol>
              </div>
            )}
            <div role="status">
              {channel && confirmed && (
                <div className="mt-1 rounded-lg border border-[#ecebe5] bg-[#faf9f6] px-3 py-2 text-sm">
                  <p className="font-semibold">{channel.name}</p>
                  <p className="text-fern">{channel.handle}</p>
                  <p className="font-mono text-xs break-all text-fern">{channel.channelId}</p>
                  {channel.channelId !== saved?.channelId && (
                    <p className="mt-1 text-xs">Is this your channel? Save to connect it.</p>
                  )}
                </div>
              )}
            </div>
          </div>

          <Field
            label="Cut-off (UTC)"
            hint="Videos published before this stay out. Move it back later to bring older ones in; the sync reads them over the next runs."
          >
            <input
              type="datetime-local"
              value={cutoff}
              onChange={(event) => setCutoff(event.target.value)}
              required
              className={inputClass}
            />
          </Field>
          <Field label="Default language" hint="For videos that name no language: their trail.">
            <select
              value={defaultLang}
              onChange={(event) => setDefaultLang(event.target.value as Locale)}
              className={inputClass}
            >
              {LOCALES.map((locale) => (
                <option key={locale} value={locale}>
                  {LANGUAGES[locale]}
                </option>
              ))}
            </select>
          </Field>
          <Toggle
            label="Sync this channel"
            hint="Every hour, and when you press Sync now."
            checked={enabled}
            onChange={setEnabled}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="btn"
              disabled={saving || !!saveBlocked || !changed}
              aria-describedby={`${ids}-save`}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <p
              id={`${ids}-save`}
              role="status"
              className={`text-sm ${
                saveMessage && !saveMessage.ok ? 'text-[#a65151]' : 'text-fern'
              }`}
            >
              {saveMessage?.text ?? (changed ? (saveBlocked ?? '') : 'No changes to save.')}
            </p>
          </div>
        </form>

        <SyncPanel
          state={state}
          words={WORDS}
          blocked={syncBlocked}
          sync={syncYouTubeAction}
          id={ids}
        />
      </div>
    </section>
  )
}
