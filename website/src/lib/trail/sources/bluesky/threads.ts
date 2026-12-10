/*
 * "N more" on the first post of a self-thread: how many posts follow it.
 *
 * The API's own count, when it gives one (`opThreadPostCount` and `opThreadPostIndex`), counts
 * posts the feed leaves out too, so it wins. Older threads carry none; for those, count the
 * owner's own continuation posts a run read: replies whose root is the first post and whose
 * parent is the owner's. A reply is written after the post it answers and the feed comes newest
 * first, so every continuation comes before its first post: a run that started at the newest post
 * read all of them by the time it read the first post, even if it stopped after that (page limit,
 * error). A run that continued from a cursor did not read what came before the cursor, so its
 * count is unknown, not small.
 */

const MAX = 100 // the schema's limit

export interface ThreadCount {
  /** Posts that follow the first one, as the card shows them; 0 when unknown. */
  threadMore: number
  /** False when this run could not count the whole thread. */
  known: boolean
}

/**
 * The count for one first post. `api` is the API's count (`opThreadPostCount` less
 * `opThreadPostIndex`) or null; `continuations` the distinct continuation posts the run read;
 * `fromNewest` whether the run started at the newest post.
 */
export function threadCount(
  api: number | null,
  continuations: number,
  fromNewest: boolean
): ThreadCount {
  if (api !== null) return { threadMore: Math.min(MAX, Math.max(0, api)), known: true }
  if (!fromNewest) return { threadMore: 0, known: false }
  return { threadMore: Math.min(MAX, continuations), known: true }
}

/** The count an incoming item carries: unknown while `threadMore` is listed as incomplete. */
export function incomingThreadCount(item: {
  payload: { threadMore: number }
  incomplete?: readonly string[]
}): ThreadCount {
  return { threadMore: item.payload.threadMore, known: !item.incomplete?.includes('threadMore') }
}

/**
 * What a sync stores as the count of a post (`stored`: what it holds, if anything): a count this
 * run could not complete changes nothing, and a count never goes down because a later run read
 * less of the feed.
 */
export function syncedThreadMore(stored: number | undefined, incoming: ThreadCount): number {
  const before = stored ?? 0
  return incoming.known ? Math.max(before, incoming.threadMore) : before
}
