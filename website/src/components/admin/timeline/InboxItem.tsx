'use client'

import { createTranslator, NextIntlClientProvider } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useSyncExternalStore, useTransition } from 'react'
import { deleteTrailItemAction, updateTrailItemAction } from '@/app/admin/actions/timeline'
import { ExternalIcon } from '@/components/icons'
import { CardPreview } from '@/components/trail/cards/CardPreview'
import { cardLabel } from '@/components/trail/cards/label'
import {
  approvalPlan,
  changePlan,
  draftCaptions,
  draftEntry,
  draftPatch,
  entryProblem,
  initialDraft,
  isEmptyPatch,
  originalHref,
  previewEntry,
  sizeChoices,
  STATUS_MOVES,
  withDraftKind,
  type InboxDraft,
} from '@/lib/admin/timeline'
import { formatDateTime } from '@/lib/format'
import { site } from '@/lib/site'
import { YOUTUBE_KINDS, type CardSize, type ExternalEntry, type ExternalSource } from '@/lib/trail'
import { copyItemImages, copyLock, type CopyStep } from '@/lib/trail/copy-client'
import { ownCopies } from '@/lib/trail/copy-files'
import type { TrailItem, TrailItemStatus } from '@/lib/trail/item'
import { mediaList, type TrailItemPatch } from '@/lib/trail/moderation'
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
const KIND_NAMES = { short: 'Short', video: 'Video' } as const

/** What a copy does when its images are on the site: approve, save the owner's changes, or nothing. */
type CopyMode = 'approve' | 'save' | 'copy'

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

const images = (count: number) => `${count} ${count === 1 ? 'image' : 'images'}`

function stepText(step: CopyStep, mode: CopyMode, source: ExternalSource): string {
  if (step.phase === 'copying')
    return `Copying ${step.done} of ${step.total} from ${SOURCE_NAMES[source]}…`
  if (step.phase === 'uploading') return `Uploading ${step.done} of ${step.total} to the site…`
  return mode === 'approve' ? 'Approving…' : mode === 'save' ? 'Saving…' : 'Saving the copies…'
}

/** The draft fields of what is stored, to tell a change of them from one of anything else. */
const draftKey = (item: TrailItem) => JSON.stringify(initialDraft(item))

/** What went wrong in a copy, image by image, and what the owner can do about it. */
interface CopyFailure {
  title: string
  problems: string[]
  next: string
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
  const [version, setVersion] = useState({ at: item.updatedAt, draft: draftKey(item) })
  const [trail, setTrail] = useState<Locale>(item.locales[0] ?? 'tr')
  const [theme, setTheme] = useState<(typeof THEMES)[number]>('light')
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [failure, setFailure] = useState<CopyFailure | null>(null)
  const [confirming, setConfirming] = useState(false)
  const copying = useSyncExternalStore(copyLock.subscribe, copyLock.current, () => null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const backToDelete = useRef(false)
  const ids = useId()

  // A saved change comes back as a new version of the item: start again from what is stored. One
  // that only recorded copies leaves the draft alone.
  if (version.at !== item.updatedAt) {
    const stored = draftKey(item)
    setVersion({ at: item.updatedAt, draft: stored })
    if (stored !== version.draft) setDraft(initialDraft(item))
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
  const editable = !broken && item.status !== 'GONE'
  // Approve copies the images that are still only at the source first.
  const { toCopy, problems: approveProblems } = moves.includes('APPROVED')
    ? approvalPlan(item, patch)
    : { toCopy: [], problems: [] }
  // "Copy images" copies what the item as stored needs; a kind not saved yet waits for Save.
  const copyable = editable && !patch.kind ? approvalPlan(item, {}).toCopy : []
  const approveCopies = toCopy.length > 0 && approveProblems.length === 0
  // An approved YouTube item made another kind of card needs that card's picture first.
  const { toCopy: saveCopies, problems: saveProblems } = dirty
    ? changePlan(item, patch)
    : { toCopy: [], problems: [] }
  const busy = pending || copying !== null
  const ownImages = ownCopies(item).length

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
    if (saveCopies.length > 0) copy('save')
    else run(() => updateTrailItemAction(item.id, patch), `Saved: ${label}.`, false)
  }

  function remove() {
    setError(null)
    startTransition(async () => {
      try {
        const result = await deleteTrailItemAction(item.id)
        if (!result.ok) {
          setError(result.error ?? 'Something went wrong. Try again.')
          return
        }
        onDone(item, `Deleted: ${label}.${result.error ? ` ${result.error}` : ''}`, true)
        router.refresh()
      } catch {
        setError('Something went wrong. Try again.')
      }
    })
  }

  /**
   * Copies the images not on the site yet; then approves the item, or saves the owner's changes,
   * when all are. Not a transition: its progress shows as it goes.
   */
  async function copy(mode: CopyMode) {
    if (!copyLock.take(item.id)) return
    setError(null)
    setFailure(null)
    const change = patch
    const where = trailList(change.locales ?? item.locales)
    try {
      const outcome = await copyItemImages(
        item,
        mode === 'copy' ? null : change,
        (step) => setProgress(stepText(step, mode, entry.source)),
        mode === 'save' ? 'save' : 'approve'
      )
      const copied = outcome.recorded > 0 ? ` ${images(outcome.recorded)} copied to the site.` : ''
      if (outcome.approved) {
        onDone(item, `Approved: ${label}. It is on ${where} now.${copied}`, true)
      } else if (outcome.ok && mode === 'save') {
        onDone(item, `Saved: ${label}.${copied}`, false)
      } else if (outcome.ok && mode === 'copy') {
        const what = outcome.recorded > 0 ? `Copied ${images(outcome.recorded)}` : 'Copied'
        onDone(item, `${what} to the site: ${label}.`, false)
      } else {
        setFailure({
          title:
            mode === 'approve'
              ? 'Not approved: not every image could be copied.'
              : mode === 'save'
                ? 'Not saved: not every image could be copied.'
                : 'Not every image could be copied.',
          problems: outcome.problems,
          next:
            outcome.recorded > 0
              ? `${images(outcome.recorded)} copied and kept: trying again copies only what is still missing. Or hide the item.`
              : 'Try again later, or hide the item.',
        })
      }
      router.refresh()
    } catch {
      setError('Something went wrong. Try again.')
    } finally {
      setProgress(null)
      copyLock.release(item.id)
    }
  }

  function approve() {
    if (toCopy.length > 0) copy('approve')
    else move('APPROVED')
  }

  const setCaptions = (target: Locale) => (captions: InboxDraft['captions'][Locale]) =>
    setDraft((d) => ({ ...d, captions: { ...d.captions, [target]: captions } }))

  return (
    <li
      data-id={item.id}
      aria-busy={pending || copying === item.id || undefined}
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
              {draft.kind && (
                <Choice
                  label="Kind"
                  name={`${ids}-kind`}
                  options={YOUTUBE_KINDS}
                  value={draft.kind}
                  onChange={(kind) => setDraft((d) => withDraftKind(item, d, kind))}
                  render={(kind) => KIND_NAMES[kind]}
                  disabled={!editable || busy}
                />
              )}
              <Choice
                label="Size"
                name={`${ids}-size`}
                options={sizeChoices(draftEntry(item, draft))}
                value={draft.size}
                onChange={(size) => setDraft((d) => ({ ...d, size }))}
                render={sizeName}
                disabled={!editable || busy}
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
                disabled={!editable || busy}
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
                  disabled={!editable || busy}
                />
              ))}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {moves.map((status) => {
                const approving = status === 'APPROVED'
                const blocked = approving && approveProblems.length > 0
                const described = blocked
                  ? `${ids}-approve`
                  : approving && toCopy.length > 0
                    ? `${ids}-copy`
                    : undefined
                return (
                  <button
                    key={status}
                    type="button"
                    disabled={busy}
                    aria-disabled={blocked || undefined}
                    aria-describedby={described}
                    onClick={() => !blocked && (approving ? approve() : move(status))}
                    className={`${approving ? 'btn' : 'btn-outline'} py-1 text-xs aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
                  >
                    {MOVES[status]!.label}
                  </button>
                )
              })}
              {copyable.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  aria-describedby={`${ids}-copy`}
                  onClick={() => copy('copy')}
                  className="btn-outline py-1 text-xs"
                >
                  Copy images
                </button>
              )}
              {editable && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    aria-disabled={!dirty || saveProblems.length > 0 || undefined}
                    aria-describedby={
                      saveProblems.length > 0
                        ? `${ids}-save`
                        : saveCopies.length > 0
                          ? `${ids}-save-copy`
                          : undefined
                    }
                    onClick={save}
                    className="btn-outline py-1 text-xs aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                  >
                    Save changes
                  </button>
                  {dirty && (
                    <button
                      type="button"
                      disabled={busy}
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
                  disabled={busy}
                  onClick={() => setConfirming(true)}
                  className="btn-outline ml-auto border-[#e6c9c9] py-1 text-xs text-[#6b2d2d]"
                >
                  Delete…
                </button>
              )}
            </div>

            {(approveCopies || copyable.length > 0) && (
              <p id={`${ids}-copy`} className="text-xs text-fern">
                {approveCopies
                  ? `Approve copies ${mediaList(toCopy)} from ${SOURCE_NAMES[entry.source]} to the site first.`
                  : `Not on the site yet: ${mediaList(copyable)}. Copy images copies ${copyable.length === 1 ? 'it' : 'them'} from ${SOURCE_NAMES[entry.source]}.`}
              </p>
            )}
            {progress && (
              <p role="status" className="text-xs font-semibold">
                {progress}
              </p>
            )}
            {failure && (
              <div role="alert" className="text-xs text-[#a65151]">
                <p className="font-semibold">{failure.title}</p>
                <ul className="list-disc pl-4">
                  {failure.problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
                <p>{failure.next}</p>
              </div>
            )}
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
                {saveCopies.length > 0 && (
                  <span id={`${ids}-save-copy`}>
                    {' '}
                    Save copies {mediaList(saveCopies)} from {SOURCE_NAMES[entry.source]} to the
                    site first.
                  </span>
                )}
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
                  Delete this item for good?
                  {ownImages > 0 &&
                    ` Its ${images(ownImages)} copied to the site ${ownImages === 1 ? 'is' : 'are'} deleted with it; the avatar stays, other items show it.`}{' '}
                  If {SOURCE_NAMES[entry.source]} still has it, a later sync can bring it back as
                  pending. Hide keeps it off the trail for good
                  {ownImages > 0 ? ', and keeps its images' : ''}.
                </p>
                <span className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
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
