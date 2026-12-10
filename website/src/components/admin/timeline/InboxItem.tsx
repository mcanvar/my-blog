'use client'

import { createTranslator, NextIntlClientProvider } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { deleteTrailItemAction, updateTrailItemAction } from '@/app/admin/actions/timeline'
import { ExternalIcon } from '@/components/icons'
import { CardPreview } from '@/components/trail/cards/CardPreview'
import { cardLabel } from '@/components/trail/cards/label'
import {
  changeProblems,
  draftCaptions,
  draftPatch,
  entryProblem,
  initialDraft,
  isEmptyPatch,
  originalHref,
  previewEntry,
  sizeChoices,
  STATUS_MOVES,
  type InboxDraft,
} from '@/lib/admin/timeline'
import { formatDateTime } from '@/lib/format'
import { site } from '@/lib/site'
import type { CardSize, ExternalEntry } from '@/lib/trail'
import type { TrailItem, TrailItemStatus } from '@/lib/trail/item'
import type { TrailItemPatch } from '@/lib/trail/moderation'
import { LOCALES, type Locale } from '@/lib/types'
import { StatusBadge } from '../ui'
import { Choice, Toggles } from './controls'
import { PhotoWords, TRAIL_NAMES } from './PhotoWords'
import { RemoteMediaPreview } from './RemoteMediaPreview'
import { SOURCE_NAMES, SourceMark } from './SourceMark'
import type { CardMessages } from './types'

/** The gallery's compact cell: a 2x2 card fits beside the controls on a laptop. */
const PREVIEW_CELL = { column: '13rem', row: '15.5rem' }
const THEMES = ['light', 'dark'] as const
const MOVES: Partial<Record<TrailItemStatus, { label: string; done: string }>> = {
  APPROVED: { label: 'Approve', done: 'Approved' },
  HIDDEN: { label: 'Hide', done: 'Hidden' },
  PENDING: { label: 'Back to pending', done: 'Back to pending' },
}

const sizeName = (size: CardSize) => size.replace('x', '×')

function labelOf(entry: ExternalEntry, locale: Locale, messages: CardMessages): string {
  try {
    const t = createTranslator({
      locale,
      messages,
      namespace: 'Cards.label',
      timeZone: site.timeZone,
    })
    return cardLabel(entry, t, locale)
  } catch {
    return entry.id
  }
}

function trailList(locales: Locale[]): string {
  const names = locales.map((locale) => TRAIL_NAMES[locale])
  return `the ${names.join(' and ')} ${names.length === 1 ? 'trail' : 'trails'}`
}

interface InboxItemProps {
  item: TrailItem
  messages: Record<Locale, CardMessages>
  mediaBaseUrl?: string
  headingId: string
  /** After a change: what to announce, and whether the item left this list. */
  onDone: (item: TrailItem, message: string, left: boolean) => void
}

export function InboxItem({ item, messages, mediaBaseUrl, headingId, onDone }: InboxItemProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [draft, setDraft] = useState<InboxDraft>(() => initialDraft(item))
  const [version, setVersion] = useState(item.updatedAt)
  const [trail, setTrail] = useState<Locale>(item.locales[0] ?? 'tr')
  const [theme, setTheme] = useState<(typeof THEMES)[number]>('light')
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const backToDelete = useRef(false)
  const ids = useId()

  // A saved change comes back as a new version of the item: start again from what is stored.
  if (version !== item.updatedAt) {
    setVersion(item.updatedAt)
    setDraft(initialDraft(item))
  }

  useEffect(() => {
    if (confirming) cancelRef.current?.focus()
    else if (backToDelete.current) deleteRef.current?.focus()
    backToDelete.current = false
  }, [confirming])

  function keep() {
    backToDelete.current = true
    setConfirming(false)
  }

  const { entry } = item
  /** A stored entry the schema refuses: shown as a problem, and only its status can change. */
  const broken = entryProblem(entry)
  const patch: TrailItemPatch = broken ? {} : draftPatch(item, draft)
  const dirty = !isEmptyPatch(patch)
  const moves = STATUS_MOVES[item.status]
  const approveProblems = moves.includes('APPROVED')
    ? changeProblems(item, { ...patch, status: 'APPROVED' })
    : []
  const saveProblems = dirty ? changeProblems(item, patch) : []
  const editable = !broken && item.status !== 'GONE'

  const locale = draft.locales.includes(trail) ? trail : (draft.locales[0] ?? 'tr')
  const preview = broken ? null : previewEntry(item, draft, locale)
  const previewProblem = broken ?? (preview && entryProblem(preview))
  // A broken entry may lack what the label reads; `labelOf` falls back to its id.
  const label = labelOf(preview ?? (entry as ExternalEntry), locale, messages[locale])
  const original = originalHref(entry)

  function run(
    action: () => Promise<{ ok: boolean; error?: string }>,
    message: string,
    left: boolean
  ) {
    setError(null)
    startTransition(async () => {
      try {
        const result = await action()
        if (!result.ok) {
          setError(result.error ?? 'Something went wrong. Try again.')
          return
        }
        onDone(item, message, left)
        router.refresh()
      } catch {
        setError('Something went wrong. Try again.')
      }
    })
  }

  function move(status: TrailItemStatus) {
    const done = MOVES[status]!.done
    const where =
      status === 'APPROVED' ? ` It is on ${trailList(patch.locales ?? item.locales)} now.` : ''
    run(
      () => updateTrailItemAction(item.id, { ...patch, status }),
      `${done}: ${label}.${where}`,
      true
    )
  }

  function save() {
    if (!dirty || saveProblems.length > 0) return
    run(() => updateTrailItemAction(item.id, patch), `Saved: ${label}.`, false)
  }

  function remove() {
    run(() => deleteTrailItemAction(item.id), `Deleted: ${label}.`, true)
  }

  const setCaptions = (target: Locale) => (captions: InboxDraft['captions'][Locale]) =>
    setDraft((d) => ({ ...d, captions: { ...d.captions, [target]: captions } }))

  return (
    <li
      data-id={item.id}
      aria-busy={pending || undefined}
      className={`rounded-xl border border-[#e4e3dd] bg-white p-4 transition-opacity ${pending ? 'opacity-60' : ''}`}
    >
      <article
        aria-labelledby={headingId}
        className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_29rem]"
      >
        <div className="flex min-w-0 flex-col gap-4">
          <header className="flex flex-col gap-1">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <SourceMark source={entry.source} className="size-4.5 shrink-0" />
              <span className="font-semibold">{SOURCE_NAMES[entry.source]}</span>
              <StatusBadge status={item.status} />
            </p>
            <h2
              id={headingId}
              tabIndex={-1}
              lang={locale}
              className="text-lg leading-snug font-bold break-words"
            >
              {label}
            </h2>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-fern">
              <span>Happened {formatDateTime(entry.occurredAt, 'en')}</span>
              <span>Synced {item.syncedAt ? formatDateTime(item.syncedAt, 'en') : 'never'}</span>
              {item.approvedAt && item.status === 'APPROVED' && (
                <span>Approved {formatDateTime(item.approvedAt, 'en')}</span>
              )}
              {original && (
                <a
                  href={original}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline hover:text-ink"
                >
                  Open original <ExternalIcon size={12} />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              )}
            </p>
          </header>

          {item.status === 'GONE' && (
            <p className="text-sm text-fern">
              Deleted at its source. It is on no trail and cannot be approved again.
            </p>
          )}

          {!broken && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <Choice
                label="Size"
                name={`${ids}-size`}
                options={sizeChoices(entry)}
                value={draft.size}
                onChange={(size) => setDraft((d) => ({ ...d, size }))}
                render={sizeName}
                disabled={!editable || pending}
              />
              <Toggles
                label="Trails"
                options={LOCALES}
                value={draft.locales}
                min={1}
                onChange={(locales) => setDraft((d) => ({ ...d, locales }))}
                render={(l) => (
                  <>
                    {l.toUpperCase()}
                    <span className="sr-only"> ({TRAIL_NAMES[l]} trail)</span>
                  </>
                )}
                disabled={!editable || pending}
              />
            </div>
          )}

          {!broken && entry.source === 'google-photos' && (
            <div className="grid gap-3 2xl:grid-cols-2">
              {draft.locales.map((target) => (
                <PhotoWords
                  key={target}
                  locale={target}
                  photos={entry.payload.photos}
                  captions={draftCaptions(item, draft, target)}
                  onChange={setCaptions(target)}
                  mediaBaseUrl={mediaBaseUrl}
                  disabled={!editable || pending}
                />
              ))}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {moves.map((status) => {
                const blocked = status === 'APPROVED' && approveProblems.length > 0
                return (
                  <button
                    key={status}
                    type="button"
                    disabled={pending}
                    aria-disabled={blocked || undefined}
                    aria-describedby={blocked ? `${ids}-approve` : undefined}
                    onClick={() => !blocked && move(status)}
                    className={`${status === 'APPROVED' ? 'btn' : 'btn-outline'} py-1 text-xs aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
                  >
                    {MOVES[status]!.label}
                  </button>
                )
              })}
              {editable && (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    aria-disabled={!dirty || saveProblems.length > 0 || undefined}
                    aria-describedby={saveProblems.length > 0 ? `${ids}-save` : undefined}
                    onClick={save}
                    className="btn-outline py-1 text-xs aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                  >
                    Save changes
                  </button>
                  {dirty && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setDraft(initialDraft(item))}
                      className="btn-outline py-1 text-xs"
                    >
                      Discard changes
                    </button>
                  )}
                </>
              )}
              {!confirming && (
                <button
                  ref={deleteRef}
                  type="button"
                  disabled={pending}
                  onClick={() => setConfirming(true)}
                  className="btn-outline ml-auto border-[#e6c9c9] py-1 text-xs text-[#6b2d2d]"
                >
                  Delete…
                </button>
              )}
            </div>

            {approveProblems.length > 0 && (
              <div id={`${ids}-approve`} className="text-xs text-[#7a5a12]">
                <p className="font-semibold">Cannot be approved yet:</p>
                <ul className="list-disc pl-4">
                  {approveProblems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              </div>
            )}
            {saveProblems.length > 0 && (
              <div id={`${ids}-save`} className="text-xs text-[#7a5a12]">
                <p className="font-semibold">Cannot be saved:</p>
                <ul className="list-disc pl-4">
                  {saveProblems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              </div>
            )}
            {dirty && saveProblems.length === 0 && (
              <p className="text-xs text-fern">
                Unsaved changes.
                {moves.length > 0 &&
                  ` ${moves.map((s) => MOVES[s]!.label).join(' and ')} save them too.`}
              </p>
            )}

            {confirming && (
              <div
                role="group"
                aria-labelledby={`${ids}-confirm`}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') keep()
                }}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-[#e6c9c9] bg-[#fbf4f4] p-3 text-xs text-[#6b2d2d]"
              >
                <p id={`${ids}-confirm`} className="mr-auto max-w-prose">
                  Delete this item for good? If {SOURCE_NAMES[entry.source]} still has it, a later
                  sync can bring it back as pending. Hide keeps it off the trail for good.
                </p>
                <span className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={remove}
                    className="btn border-[#6b2d2d] bg-[#6b2d2d] py-1 text-xs text-white"
                  >
                    Delete
                  </button>
                  <button
                    ref={cancelRef}
                    type="button"
                    onClick={keep}
                    className="btn-outline py-1 text-xs"
                  >
                    Keep it
                  </button>
                </span>
              </div>
            )}

            {error && (
              <p role="alert" className="text-xs text-[#a65151]">
                {error}
              </p>
            )}
          </div>
        </div>

        <figure className="flex min-w-0 flex-col gap-2 xl:sticky xl:top-4 xl:self-start">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {draft.locales.length > 1 && (
              <Choice
                label="Preview"
                name={`${ids}-trail`}
                options={draft.locales}
                value={locale}
                onChange={setTrail}
                render={(l) => (
                  <>
                    {l.toUpperCase()}
                    <span className="sr-only"> ({TRAIL_NAMES[l]} trail)</span>
                  </>
                )}
              />
            )}
            <Choice
              label="Theme"
              name={`${ids}-theme`}
              options={THEMES}
              value={theme}
              onChange={setTheme}
              render={(t) => (t === 'light' ? 'Light' : 'Dark')}
            />
          </div>
          <div data-theme={theme} className="overflow-x-auto rounded-xl bg-paper p-4 text-ink">
            {previewProblem || !preview ? (
              <p className="max-w-prose text-sm">
                <strong>The trail drops this entry:</strong> {previewProblem}
              </p>
            ) : (
              <NextIntlClientProvider
                locale={locale}
                messages={messages[locale]}
                timeZone={site.timeZone}
              >
                <RemoteMediaPreview>
                  <CardPreview
                    entry={preview}
                    size={draft.size}
                    cell={PREVIEW_CELL}
                    locale={locale}
                    headingId={`${headingId}-card`}
                    mediaBaseUrl={mediaBaseUrl}
                  />
                </RemoteMediaPreview>
              </NextIntlClientProvider>
            )}
          </div>
          <figcaption className="text-xs text-fern">
            Preview: the {TRAIL_NAMES[locale]} trail at {sizeName(draft.size)}, {theme} theme.
          </figcaption>
        </figure>
      </article>
    </li>
  )
}
