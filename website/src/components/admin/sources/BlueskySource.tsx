'use client'

import { useId, useState, useTransition } from 'react'
import {
  lookUpBlueskyAction,
  saveBlueskySourceAction,
  syncBlueskyAction,
} from '@/app/admin/actions/sources'
import type { BlueskyAccount, BlueskyNote, BlueskySkip } from '@/lib/trail/sources/bluesky'
import type { SourceState } from '@/lib/trail/sync/state'
import { LOCALES, type Locale } from '@/lib/types'
import { Field, inputClass, Toggle } from '../editor/fields'
import { SourceMark } from '../timeline/SourceMark'
import { fromField, section, SyncPanel, toField, type RunWords } from './SyncPanel'

const SKIPS: Record<BlueskySkip, [string, string]> = {
  'before-cutoff': ['post from before the cut-off', 'posts from before the cut-off'],
  thread: ['later post of a thread', 'later posts of threads'],
  repost: ['repost', 'reposts'],
  reply: ['reply to someone else', 'replies to others'],
  labelled: ['post with a content label', 'posts with a content label'],
  'other-author': ['post by someone else', 'posts by others'],
}
const NOTES: Record<BlueskyNote, string> = {
  'facet-dropped': 'links or tags that could not be placed in the text',
  'quote-unavailable': 'quoted posts that are gone or blocked',
  'quote-signed-in-only': 'quoted posts their authors show to signed-in people only',
}
const LANGUAGES: Record<Locale, string> = { tr: 'Turkish', en: 'English' }

/** A post's address on Bluesky from its `at://` URI, when it is one. */
function postLink(uri: string | null): string | null {
  const match =
    uri && /^at:\/\/(did:plc:[a-z2-7]{24})\/app\.bsky\.feed\.post\/([a-z2-7]{13})$/.exec(uri)
  return match ? `https://bsky.app/profile/${match[1]}/post/${match[2]}` : null
}

const WORDS: RunWords = {
  name: 'Bluesky',
  item: ['post', 'posts'],
  skips: SKIPS,
  notes: NOTES,
  link: postLink,
}

/** Connecting the Bluesky account, what comes in from it, and its last sync. */
export function BlueskySource({ state }: { state: SourceState<'bluesky'> }) {
  const saved = state.settings
  const ids = useId()
  const [handle, setHandle] = useState(saved?.handle ?? '')
  const [account, setAccount] = useState<BlueskyAccount | null>(
    saved ? { did: saved.did, handle: saved.handle, name: saved.name } : null
  )
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [cutoff, setCutoff] = useState(toField(saved?.cutoff))
  const [defaultLang, setDefaultLang] = useState<Locale>(saved?.defaultLang ?? 'tr')
  const [enabled, setEnabled] = useState(saved ? state.enabled : true)
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [looking, startLookup] = useTransition()
  const [saving, startSave] = useTransition()

  const typed = handle.trim().replace(/^@/, '').toLowerCase()
  const confirmed = !!account && (typed === account.handle || typed === account.did)
  const changed =
    !saved ||
    saved.did !== account?.did ||
    toField(saved.cutoff) !== cutoff ||
    saved.defaultLang !== defaultLang ||
    state.enabled !== enabled
  const saveBlocked = !confirmed
    ? 'Look up the handle first.'
    : !cutoff
      ? 'Choose a cut-off.'
      : null
  const syncBlocked = !saved
    ? 'Connect the account first.'
    : !state.enabled
      ? 'Syncing is off: turn it on and save.'
      : null

  function lookUp() {
    setLookupError(null)
    startLookup(async () => {
      const result = await lookUpBlueskyAction(handle)
      if (result.ok) {
        setAccount(result.account)
        setHandle(result.account.handle)
      } else setLookupError(result.error)
    })
  }

  function save() {
    if (!account || saveBlocked) return
    setSaveMessage(null)
    startSave(async () => {
      const result = await saveBlueskySourceAction({
        enabled,
        settings: { ...account, cutoff: fromField(cutoff), defaultLang },
      })
      setSaveMessage(result.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: result.error })
    })
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="flex max-w-5xl flex-col gap-4">
      <div className="flex items-center gap-2">
        <h2 id={`${ids}-title`} className="flex items-center gap-2 text-lg font-bold">
          <SourceMark source="bluesky" className="size-5" />
          Bluesky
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
          aria-labelledby={`${ids}-account`}
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <h3 id={`${ids}-account`} className="font-semibold">
            Account
          </h3>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-handle`} className="text-xs font-semibold text-nature-medium">
              Handle
            </label>
            <div className="flex gap-2">
              <input
                id={`${ids}-handle`}
                value={handle}
                onChange={(event) => setHandle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    lookUp()
                  }
                }}
                placeholder="name.bsky.social"
                autoComplete="off"
                spellCheck={false}
                aria-describedby={`${ids}-handle-hint`}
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
              id={`${ids}-handle-hint`}
              className={`text-xs ${lookupError ? 'text-[#a65151]' : 'text-fern'}`}
            >
              {lookupError ??
                'The site asks Bluesky whose account this is and syncs it by its DID.'}
            </p>
            <div role="status">
              {account && confirmed && (
                <div className="mt-1 rounded-lg border border-[#ecebe5] bg-[#faf9f6] px-3 py-2 text-sm">
                  <p className="font-semibold">{account.name}</p>
                  <p className="text-fern">@{account.handle}</p>
                  <p className="font-mono text-xs break-all text-fern">{account.did}</p>
                  {account.did !== saved?.did && (
                    <p className="mt-1 text-xs">Is this your account? Save to connect it.</p>
                  )}
                </div>
              )}
            </div>
          </div>

          <Field
            label="Cut-off (UTC)"
            hint="Posts written before this stay out. Move it back later to bring older posts in; the sync reads them over the next runs."
          >
            <input
              type="datetime-local"
              value={cutoff}
              onChange={(event) => setCutoff(event.target.value)}
              required
              className={inputClass}
            />
          </Field>
          <Field label="Default language" hint="For posts that name no language: their trail.">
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
            label="Sync this account"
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
          sync={syncBlueskyAction}
          id={ids}
        />
      </div>
    </section>
  )
}
