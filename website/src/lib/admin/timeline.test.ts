import { describe, expect, it } from 'vitest'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { defaultSettings } from '../site'
import { withCopies } from '../trail/copies'
import type { PhotosEntry } from '../trail/entry'
import type { TrailItem } from '../trail/item'
import {
  approvalPlan,
  changePlan,
  changeProblems,
  draftCaptions,
  draftEntry,
  draftPatch,
  entryProblem,
  inboxPage,
  initialDraft,
  INBOX_PAGE_SIZE,
  isEmptyPatch,
  originalHref,
  pageLinks,
  previewEntry,
  sizeChoices,
  trailsTouched,
  withDraftKind,
} from './timeline'

const items = buildFixtureTrail(defaultSettings)

function fixture(test: (item: TrailItem) => boolean): TrailItem {
  const item = items.find(test)
  if (!item) throw new Error('No such fixture')
  return structuredClone(item)
}
const pendingPost = fixture(
  (i) =>
    i.entry.source === 'bluesky' &&
    i.status === 'PENDING' &&
    i.entry.payload.images.length === 0 &&
    !i.entry.payload.external
)
const approvedPost = fixture((i) => i.entry.source === 'bluesky' && i.status === 'APPROVED')
const moment = fixture(
  (i) =>
    i.entry.source === 'google-photos' &&
    i.status === 'PENDING' &&
    i.entry.payload.photos.length === 2
)
const photosOf = (item: TrailItem) => (item.entry as PhotosEntry).payload.photos

describe('inbox draft', () => {
  it('starts as stored and changes nothing until something is edited', () => {
    for (const item of items) {
      const draft = initialDraft(item)
      expect(draftPatch(item, draft), item.id).toEqual({})
      expect(isEmptyPatch(draftPatch(item, draft))).toBe(true)
    }
  })

  it('sends only what differs, with trails in the site order', () => {
    const draft = initialDraft(pendingPost)
    draft.size = '2x1'
    draft.locales = ['en', 'tr']
    expect(draftPatch(pendingPost, draft)).toEqual({ size: '2x1', locales: ['tr', 'en'] })
    draft.size = pendingPost.entry.size
    draft.locales = [...pendingPost.locales]
    expect(draftPatch(pendingPost, draft)).toEqual({})
  })

  it('gives a photo one alt text per photo, and sends the words of a trail only when they change', () => {
    const draft = initialDraft(moment)
    const tr = draftCaptions(moment, draft, 'tr')
    expect(tr.alts).toHaveLength(photosOf(moment).length)
    expect(tr).toEqual(moment.captions!.tr)

    // Spaces around the words are not a change; the rules trim them.
    expect(tr.place).toBeTruthy()
    draft.captions = { ...draft.captions, tr: { ...tr, place: ` ${tr.place} `, title: '' } }
    expect(tr.title).toBeNull()
    expect(draftPatch(moment, draft)).toEqual({})

    const alts = [...tr.alts]
    alts[1] = ''
    draft.captions = { ...draft.captions, tr: { ...tr, alts } }
    expect(draftPatch(moment, draft)).toEqual({ captions: { tr: { ...tr, alts } } })

    // A trail that is switched off keeps its stored words.
    draft.locales = ['en']
    expect(draftPatch(moment, draft)).toEqual({ locales: ['en'] })
  })

  it('starts empty words for a trail that has none', () => {
    const fresh = { ...structuredClone(moment), captions: undefined }
    const draft = initialDraft(fresh)
    expect(draftCaptions(fresh, draft, 'en')).toEqual({ title: null, place: null, alts: ['', ''] })
    expect(draftPatch(fresh, draft)).toEqual({})
    draft.captions = { en: { title: 'Ayder', place: null, alts: ['One', ''] } }
    expect(draftPatch(fresh, draft)).toEqual({
      captions: { en: { title: 'Ayder', place: null, alts: ['One', ''] } },
    })
  })

  it('previews the size and the words of the draft, as one trail shows them', () => {
    const draft = initialDraft(moment)
    draft.size = '2x2'
    draft.captions = { en: { title: 'Typed title', place: 'Typed place', alts: ['a', 'b'] } }
    const en = previewEntry(moment, draft, 'en') as PhotosEntry
    expect(en.size).toBe('2x2')
    expect(en.lang).toBe('en')
    expect(en.payload.title).toBe('Typed title')
    expect(en.payload.photos.map((photo) => photo.alt)).toEqual(['a', 'b'])
    // A trail with nothing typed shows no words at all, as it would once approved.
    const tr = previewEntry(moment, { ...draft, captions: {} }, 'tr') as PhotosEntry
    expect(tr.payload.title).toBeNull()
    expect(tr.payload.photos.map((photo) => photo.alt)).toEqual(['', ''])

    const post = previewEntry(pendingPost, { ...initialDraft(pendingPost), size: '1x2' }, 'en')
    expect(post).toEqual({ ...pendingPost.entry, size: '1x2' })
  })

  it('previews images not copied yet from Bluesky, and copied ones from the site', () => {
    const video = fixture((i) => i.id === 'bluesky:3m7tvideotxt2')
    const preview = previewEntry(video, initialDraft(video), 'tr')
    expect(preview).toEqual(video.entry)
    expect(entryProblem(video.entry)).toBeNull()

    const copied = fixture((i) => i.id === 'bluesky:3m7tcopied002')
    const shown = previewEntry(copied, initialDraft(copied), 'tr')
    expect(JSON.stringify(shown)).not.toMatch(/cdn\.bsky\.app/)
    expect(shown).toEqual(withCopies(copied.entry, copied.copies))
  })
})

describe('inbox checks', () => {
  it('asks the shared rules, so a photo without an alt text cannot be approved', () => {
    expect(changeProblems(pendingPost, { status: 'APPROVED' })).toEqual([])
    const draft = initialDraft(moment)
    const tr = draftCaptions(moment, draft, 'tr')
    draft.captions = { ...draft.captions, tr: { ...tr, alts: [tr.alts[0]!, '  '] } }
    expect(changeProblems(moment, { ...draftPatch(moment, draft), status: 'APPROVED' })).toEqual([
      'Turkish trail: photo 2 needs an alt text.',
    ])
    // Saving the words without approving is fine.
    expect(changeProblems(moment, draftPatch(moment, draft))).toEqual([])
  })

  it('passes on the rules’ reasons when a stored payload is unreadable', () => {
    const broken = { ...structuredClone(moment), entry: { ...moment.entry, payload: {} } }
    const cannotRead = "This item's stored content cannot be read (its list of photos is missing)"
    expect(
      changeProblems(broken as TrailItem, {
        status: 'APPROVED',
        captions: { tr: { title: null, place: null, alts: [] } },
      })
    ).toEqual([`${cannotRead}, so its words cannot be changed.`])
    expect(changeProblems(broken as TrailItem, { status: 'APPROVED' })).toEqual([
      `${cannotRead}, so it cannot be approved. Hide it or delete it, then add it again from its source.`,
    ])
    expect(changeProblems(broken as TrailItem, { status: 'HIDDEN' })).toEqual([])
  })

  it('names what the schema refuses, or nothing', () => {
    expect(entryProblem(pendingPost.entry)).toBeNull()
    const broken = { ...pendingPost.entry, href: 'http://bsky.app/profile/a/post/1' }
    expect(entryProblem(broken)).toMatch(/^href: /)
    const elsewhere = structuredClone(pendingPost.entry)
    if (elsewhere.source !== 'bluesky') throw new Error('Not Bluesky')
    elsewhere.payload.author.avatar = 'https://example.com/me.png'
    expect(entryProblem(elsewhere)).toMatch(/^payload\.author\.avatar: /)
  })

  it('offers the allowed sizes in one order, whatever the current one', () => {
    expect(sizeChoices(pendingPost.entry)).toEqual(['1x1', '2x1', '1x2'])
    expect(sizeChoices({ ...pendingPost.entry, size: '1x2' })).toEqual(['1x1', '2x1', '1x2'])
  })

  it('opens only https originals', () => {
    expect(originalHref(pendingPost.entry)).toBe(pendingPost.entry.href)
    expect(originalHref({ href: null })).toBeNull()
    expect(originalHref({ href: 'javascript:alert(1)' })).toBeNull()
    expect(originalHref({ href: 'http://bsky.app/x' })).toBeNull()
    expect(originalHref({ href: 'not a url' })).toBeNull()
  })
})

describe('trails a change touches', () => {
  const tr = { status: 'PENDING' as const, locales: ['tr' as const] }
  const both = { status: 'APPROVED' as const, locales: ['tr' as const, 'en' as const] }

  it('are the trails an item joins or leaves', () => {
    expect(trailsTouched(tr, { status: 'APPROVED' })).toEqual(['tr'])
    expect(trailsTouched(tr, { status: 'APPROVED', locales: ['en'] })).toEqual(['tr', 'en'])
    expect(trailsTouched(both, { status: 'HIDDEN' })).toEqual(['tr', 'en'])
    expect(trailsTouched(both, { status: 'PENDING' })).toEqual(['tr', 'en'])
    expect(trailsTouched({ ...both, locales: ['en'] }, { locales: ['tr'] })).toEqual(['tr', 'en'])
  })

  it('include an approved item that changes how it looks', () => {
    expect(trailsTouched(both, { size: '2x2' })).toEqual(['tr', 'en'])
    expect(
      trailsTouched(both, { captions: { en: { title: null, place: null, alts: [] } } })
    ).toEqual(['tr', 'en'])
    expect(trailsTouched(approvedPost, { status: 'APPROVED' })).toEqual([])
    expect(trailsTouched(approvedPost, {})).toEqual([])
  })

  it('are none while an item is not public', () => {
    expect(trailsTouched(tr, { size: '2x1', locales: ['tr', 'en'] })).toEqual([])
    expect(trailsTouched({ status: 'HIDDEN', locales: ['en'] }, { status: 'PENDING' })).toEqual([])
  })
})

describe('inbox pages', () => {
  it('keeps the page asked for within the pages there are', () => {
    expect(inboxPage(0, undefined)).toEqual({ page: 1, totalPages: 1, start: 0 })
    expect(inboxPage(35, '2')).toEqual({ page: 2, totalPages: 4, start: INBOX_PAGE_SIZE })
    expect(inboxPage(35, '9')).toMatchObject({ page: 4, start: 3 * INBOX_PAGE_SIZE })
    for (const odd of ['0', '-1', 'x', '1.5', ['2'], 2]) {
      expect(inboxPage(35, odd).page).toBe(1)
    }
  })

  it('links the first, the last and the neighbours, with gaps', () => {
    expect(pageLinks(1, 1)).toEqual([1])
    // A gap of one page shows that page instead.
    expect(pageLinks(1, 4)).toEqual([1, 2, 3, 4])
    expect(pageLinks(1, 5)).toEqual([1, 2, null, 5])
    expect(pageLinks(4, 10)).toEqual([1, 2, 3, 4, 5, null, 10])
    expect(pageLinks(6, 12)).toEqual([1, null, 5, 6, 7, null, 12])
    expect(pageLinks(12, 12)).toEqual([1, null, 11, 12])
  })
})

describe('approving with images still at the source', () => {
  const video = fixture((i) => i.id === 'bluesky:3m7tvideotxt2')

  it('copies them first: the copy itself is no reason not to approve', () => {
    const { toCopy, problems } = approvalPlan(video, {})
    expect(toCopy.map((m) => m.role)).toEqual(['avatar', 'video-still'])
    expect(problems).toEqual([])
    // Without copying, the rules refuse it.
    expect(changeProblems(video, { status: 'APPROVED' })).toHaveLength(1)
  })

  it('keeps every other reason', () => {
    expect(approvalPlan(video, { size: '1x1' }).problems).toEqual([
      expect.stringMatching(/^This card does not come in that size; it allows /),
    ])
    const unreadable = { ...video, entry: { ...video.entry, payload: {} } } as TrailItem
    expect(approvalPlan(unreadable, {})).toEqual({
      toCopy: [],
      problems: [
        "This item's stored content cannot be read (its list of images is missing), so it cannot be approved. Hide it or delete it, then add it again from its source.",
      ],
    })
    const gone = { ...video, status: 'GONE' as const }
    expect(approvalPlan(gone, {}).problems).toEqual([
      'This item was deleted at its source; it cannot be approved.',
    ])
  })

  it('has nothing to copy once every image has a copy', () => {
    const copied = fixture((i) => i.id === 'bluesky:3m7tcopied002')
    expect(approvalPlan(copied, {})).toEqual({ toCopy: [], problems: [] })
  })

  it('copies a YouTube item’s avatar and the picture its card draws first', () => {
    const short = fixture((i) => i.id === 'youtube:shortRemote')
    const { toCopy, problems } = approvalPlan(short, {})
    expect(toCopy.map((m) => [m.role, m.key])).toEqual([
      ['avatar', 'avatar/fixturechannelavatar00'],
      ['frame', 'shortRemote/frame'],
    ])
    expect(problems).toEqual([])
    const copied = { ...fixture((i) => i.id === 'youtube:shortCopied'), status: 'PENDING' as const }
    expect(approvalPlan(copied, {})).toEqual({ toCopy: [], problems: [] })
  })
})

describe('Short or video', () => {
  const short = fixture((i) => i.id === 'youtube:shortCopied') // approved, frame copied
  const video = fixture((i) => i.id === 'youtube:videoRemote') // pending, 2x1

  it('is a choice of the draft, sent only when it changes, with a size the card comes in', () => {
    const draft = initialDraft(video)
    expect(draft.kind).toBe('video')
    expect(initialDraft(fixture((i) => i.entry.source === 'bluesky')).kind).toBeNull()
    const asShort = withDraftKind(video, draft, 'short')
    // A 2x1 video becomes a Short at the Short card's own size.
    expect(asShort).toMatchObject({ kind: 'short', size: '2x2' })
    expect(draftPatch(video, asShort)).toEqual({ kind: 'short', size: '2x2' })
    expect(sizeChoices(draftEntry(video, asShort))).toEqual(['1x2', '2x2'])
    expect(draftPatch(video, withDraftKind(video, asShort, 'video'))).toEqual({ size: '2x2' })
    // A size both cards come in stays.
    expect(withDraftKind(short, initialDraft(short), 'video')).toMatchObject({ size: '2x2' })
  })

  it('previews the card of the draft’s kind, with its own picture and link', () => {
    const preview = previewEntry(video, withDraftKind(video, initialDraft(video), 'short'), 'en')
    if (preview.source !== 'youtube') throw new Error('Not YouTube')
    expect(preview.payload.kind).toBe('short')
    expect(preview.href).toBe('https://www.youtube.com/shorts/videoRemote')
    expect(preview.payload.frame?.src).toBe('https://i.ytimg.com/vi/videoRemote/oardefault.jpg')
  })

  it('copies the picture the new card draws before an approved item changes', () => {
    const { toCopy, problems } = changePlan(short, { kind: 'video' })
    expect(toCopy.map((m) => m.key)).toEqual(['shortCopied/thumbnail'])
    expect(problems).toEqual([])
    // Without the copy the rules refuse it: the item would leave its trail.
    expect(changeProblems(short, { kind: 'video' })).toEqual([
      "Not copied to the site yet: the video's thumbnail. Copy it from YouTube, then approve.",
    ])
    // A pending item changes at once, and copies when it is approved.
    expect(changePlan(video, { kind: 'short', size: '2x2' })).toEqual({ toCopy: [], problems: [] })
  })

  it('touches the trails of an approved item', () => {
    expect(trailsTouched(short, { kind: 'video' })).toEqual(['en'])
    expect(trailsTouched(video, { kind: 'short' })).toEqual([])
  })
})
