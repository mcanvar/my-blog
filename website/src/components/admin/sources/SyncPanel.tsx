'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import type { SyncActionResult } from '@/app/admin/actions/sources'
import { formatDateTime } from '@/lib/format'
import type { SourceState, SyncResult } from '@/lib/trail/sync/state'

/*
 * What the sources page shows of every source the same way: when it last ran, what that run did,
 * its error, and "Sync now".
 */

export const section = 'flex flex-col gap-4 rounded-xl border border-[#e4e3dd] bg-white p-5'

/** A time in UTC as a datetime-local field holds it ("2025-08-04T12:00"), and back. */
export const toField = (iso: string | null | undefined) =>
  iso ? new Date(iso).toISOString().slice(0, 16) : ''
export const fromField = (value: string) => `${value.slice(0, 16)}:00.000Z`

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** How a source's last run is told: its own words for what it reads and leaves out. */
export interface RunWords {
  /** The source's name. */
  name: string
  /** What it reads: "post"/"posts", "video"/"videos". */
  item: [string, string]
  /** What was left out, by reason: one and many. */
  skips: Record<string, [string, string]>
  /** Parts of items that were left out, by reason. */
  notes: Record<string, string>
  /** The original of an item that could not be read, when its address is one. */
  link: (uri: string | null) => string | null
}

export function summary(result: SyncResult, words: RunWords): string {
  const parts = [`${result.new} new`, `${result.updated} updated`, `${result.unchanged} unchanged`]
  if (result.failed) parts.push(`${result.failed} not saved`)
  if (result.unreadable) parts.push(`${result.unreadable} unreadable`)
  const more = result.caughtUp ? '' : ` Older ${words.item[1]} continue on the next run.`
  const quota = result.quota !== undefined ? ` ${quotaText(result.quota)}` : ''
  return `${parts.join(', ')}.${more}${quota}`
}

const quotaText = (units: number) =>
  `${plural(units, 'unit', 'units')} of the API key’s daily quota used (10,000 a day).`

function LastRun({ state, words }: { state: SourceState; words: RunWords }) {
  const result = state.lastResult
  if (!state.lastRunAt || !result) {
    return <p className="text-sm text-fern">Not synced yet.</p>
  }
  const skipped = Object.entries(result.skipped).filter(
    (entry): entry is [string, number] => entry[0] in words.skips && !!entry[1]
  )
  const notes = Object.entries(result.notes).filter(
    (entry): entry is [string, number] => entry[0] in words.notes && !!entry[1]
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
      {result.quota !== undefined && <p>{quotaText(result.quota)}</p>}
      {skipped.length > 0 && (
        <p>
          <span className="font-semibold">Left out:</span>{' '}
          {skipped.map(([reason, n]) => plural(n, ...words.skips[reason]!)).join(', ')}.
        </p>
      )}
      {notes.length > 0 && (
        <p>
          <span className="font-semibold">Parts left out of items:</span>{' '}
          {notes.map(([reason, n]) => `${n} ${words.notes[reason]}`).join(', ')}.
        </p>
      )}
      {result.keptImages > 0 && (
        <p>
          {plural(result.keptImages, 'image keeps its copy', 'images keep their copies')}:{' '}
          {words.name} names a new one that is not copied to the site yet.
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
            {plural(result.unreadable, ...words.item)} could not be read
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {result.unreadablePosts.map((post, i) => {
              const href = words.link(post.uri)
              return (
                <li key={`${post.uri}-${i}`}>
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
                      Open on {words.name}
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
        <p>
          Older {words.item[1]} are still to be read: the next run continues where this one stopped.
        </p>
      )}
    </div>
  )
}

interface SyncPanelProps {
  state: SourceState
  words: RunWords
  /** Why "Sync now" cannot run yet; null when it can. */
  blocked: string | null
  sync: () => Promise<SyncActionResult>
  id: string
}

/** The last run, its error, and "Sync now" with its result. */
export function SyncPanel({ state, words, blocked, sync, id }: SyncPanelProps) {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [syncing, startSync] = useTransition()

  function syncNow() {
    setMessage(null)
    startSync(async () => {
      const outcome = await sync()
      if (!outcome.ok) setMessage({ ok: false, text: outcome.error })
      else if (!outcome.ran || !outcome.result)
        setMessage({ ok: false, text: outcome.error ?? 'Nothing was synced.' })
      else {
        const text = `Synced: ${summary(outcome.result, words)}`
        setMessage({
          ok: !outcome.error,
          text: outcome.error ? `${text} ${outcome.error}` : text,
        })
      }
    })
  }

  return (
    <div className={section}>
      <h3 className="font-semibold">Last run</h3>
      <LastRun state={state} words={words} />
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
          disabled={syncing || !!blocked}
          aria-describedby={`${id}-sync`}
        >
          {syncing ? 'Syncing…' : 'Sync now'}
        </button>
        <Link href="/admin/timeline" className="btn-outline">
          Open the inbox
        </Link>
      </div>
      <p
        id={`${id}-sync`}
        role="status"
        className={`text-sm ${message && !message.ok ? 'text-[#a65151]' : 'text-fern'}`}
      >
        {message?.text ?? blocked ?? 'Items arrive in the inbox as pending.'}
      </p>
    </div>
  )
}
