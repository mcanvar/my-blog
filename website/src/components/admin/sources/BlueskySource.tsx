'use client'

import Link from 'next/link'
import { useId, useState, useTransition } from 'react'
import {
  lookUpBlueskyAction,
  saveBlueskySourceAction,
  syncBlueskyAction,
} from '@/app/admin/actions/sources'
import { formatDateTime } from '@/lib/format'
import type { BlueskyAccount, BlueskyNote, BlueskySkip } from '@/lib/trail/sources/bluesky'
import type { SourceState, SyncResult } from '@/lib/trail/sync/state'
import { LOCALES, type Locale } from '@/lib/types'
import { Field, inputClass, Toggle } from '../editor/fields'
import { SourceMark } from '../timeline/SourceMark'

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

const section = 'flex flex-col gap-4 rounded-xl border border-[#e4e3dd] bg-white p-5'

/** A time in UTC as a datetime-local field holds it ("2025-08-04T12:00"), and back. */
const toField = (iso: string | null | undefined) =>
  iso ? new Date(iso).toISOString().slice(0, 16) : ''
const fromField = (value: string) => `${value.slice(0, 16)}:00.000Z`

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** A post's address on Bluesky from its `at://` URI, when it is one. */
function postLink(uri: string | null): string | null {
  const match =
    uri && /^at:\/\/(did:plc:[a-z2-7]{24})\/app\.bsky\.feed\.post\/([a-z2-7]{13})$/.exec(uri)
  return match ? `https://bsky.app/profile/${match[1]}/post/${match[2]}` : null
}

function summary(result: SyncResult): string {
  const parts = [`${result.new} new`, `${result.updated} updated`, `${result.unchanged} unchanged`]
  if (result.failed) parts.push(`${result.failed} not saved`)
  if (result.unreadable) parts.push(`${result.unreadable} unreadable`)
  const more = result.caughtUp ? '' : ' Older posts continue on the next run.'
  return `${parts.join(', ')}.${more}`
}

function LastRun({ state }: { state: SourceState }) {
  const result = state.lastResult
  if (!state.lastRunAt || !result) {
    return <p className="text-sm text-fern">Not synced yet.</p>
  }
  const skipped = (Object.entries(result.skipped) as [BlueskySkip, number][]).filter(
    ([reason]) => reason in SKIPS
  )
  const notes = (Object.entries(result.notes) as [BlueskyNote, number][]).filter(
    ([reason]) => reason in NOTES
  )
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        {formatDateTime(state.lastRunAt, 'en')}
        <span className="text-fern">
          {' '}
          · {result.trigger === 'manual' ? 'Sync now' : 'hourly'} ·{' '}
          {plural(result.pages, 'page', 'pages')} read
        </span>
      </p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(
          [
            ['New', result.new],
            ['Updated', result.updated],
            ['Unchanged', result.unchanged],
            ['Not saved', result.failed],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-lg border border-[#ecebe5] bg-[#faf9f6] px-3 py-2">
            <dt className="text-xs text-fern">{label}</dt>
            <dd className="text-lg leading-tight font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {skipped.length > 0 && (
        <p>
          <span className="font-semibold">Left out:</span>{' '}
          {skipped.map(([reason, n]) => plural(n, ...SKIPS[reason])).join(', ')}.
        </p>
      )}
      {notes.length > 0 && (
        <p>
          <span className="font-semibold">Parts left out of items:</span>{' '}
          {notes.map(([reason, n]) => `${n} ${NOTES[reason]}`).join(', ')}.
        </p>
      )}
      {result.keptImages > 0 && (
        <p>
          {plural(result.keptImages, 'image keeps its copy', 'images keep their copies')}: Bluesky
          names a new one that is not copied to the site yet.
        </p>
      )}
      {result.held > 0 && (
        <p>
          {plural(result.held, 'approved item', 'approved items')} kept how{' '}
          {result.held === 1 ? 'it looks' : 'they look'} on the trail and only took the new counts:
          its new images are not copied to the site yet.
        </p>
      )}
      {result.unreadable > 0 && (
        <details className="rounded-lg border border-[#ecebe5] px-3 py-2">
          <summary className="cursor-pointer font-semibold">
            {plural(result.unreadable, 'post', 'posts')} could not be read
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {result.unreadablePosts.map((post, i) => {
              const href = postLink(post.uri)
              return (
                <li key={`${post.uri}-${i}`}>
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
                      Open on Bluesky
                    </a>
                  ) : (
                    <span className="text-fern">A feed item</span>
                  )}
                  : {post.reason}
                </li>
              )
            })}
          </ul>
        </details>
      )}
      {!result.caughtUp && (
        <p>Older posts are still to be read: the next run continues where this one stopped.</p>
      )}
    </div>
  )
}

/** Connecting the Bluesky account, what comes in from it, and its last sync. */
export function BlueskySource({ state }: { state: SourceState }) {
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
  const [syncMessage, setSyncMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [looking, startLookup] = useTransition()
  const [saving, startSave] = useTransition()
  const [syncing, startSync] = useTransition()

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

  function syncNow() {
    setSyncMessage(null)
    startSync(async () => {
      const outcome = await syncBlueskyAction()
      if (!outcome.ok) setSyncMessage({ ok: false, text: outcome.error })
      else if (!outcome.ran || !outcome.result)
        setSyncMessage({ ok: false, text: outcome.error ?? 'Nothing was synced.' })
      else {
        const text = `Synced: ${summary(outcome.result)}`
        setSyncMessage({
          ok: !outcome.error,
          text: outcome.error ? `${text} ${outcome.error}` : text,
        })
      }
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

        <div className={section}>
          <h3 className="font-semibold">Last run</h3>
          <LastRun state={state} />
          {state.lastError && (
            <p className="rounded-lg border border-[#ecdcdc] bg-[#fbf3f3] px-3 py-2 text-sm text-[#6b2d2d]">
              <span className="font-semibold">Last error:</span> {state.lastError}
            </p>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-[#eeede8] pt-4">
            <button
              type="button"
              className="btn"
              onClick={syncNow}
              disabled={syncing || !!syncBlocked}
              aria-describedby={`${ids}-sync`}
            >
              {syncing ? 'Syncing…' : 'Sync now'}
            </button>
            <Link href="/admin/timeline" className="btn-outline">
              Open the inbox
            </Link>
          </div>
          <p
            id={`${ids}-sync`}
            role="status"
            className={`text-sm ${syncMessage && !syncMessage.ok ? 'text-[#a65151]' : 'text-fern'}`}
          >
            {syncMessage?.text ?? syncBlocked ?? 'Items arrive in the inbox as pending.'}
          </p>
        </div>
      </div>
    </section>
  )
}
