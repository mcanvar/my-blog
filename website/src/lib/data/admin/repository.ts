import type { TrailItem, TrailItemStatus } from '../../trail/item'
import type { TrailItemPatch } from '../../trail/moderation'
import type { ChannelLookup } from '../../trail/sources/youtube/channel'
import type { SyncOutcome } from '../../trail/sync/run'
import type { PullSource, SourceSettings, SourceState } from '../../trail/sync/state'
import type {
  AdminComment,
  AdminPost,
  CommentStatus,
  Locale,
  PostRevision,
  SiteSettings,
} from '../../types'

export type PostWrite = Omit<AdminPost, 'id' | 'createdAt' | 'updatedAt'>
export type { TrailItemPatch }

export interface CommentPatch {
  status?: CommentStatus
  body?: string
}

export interface AuthorReplyInput {
  parent: AdminComment
  body: string
  authorName: string
}

export interface SourceSettingsInput<S extends PullSource = 'bluesky'> {
  enabled: boolean
  settings: SourceSettings[S]
}

export interface AdminRepository {
  listPosts(): Promise<AdminPost[]>
  getPost(id: string): Promise<AdminPost | null>
  findPostsBySlug(locale: Locale, slug: string): Promise<AdminPost[]>
  createPost(input: PostWrite): Promise<AdminPost>
  updatePost(id: string, input: PostWrite): Promise<AdminPost>
  deletePost(id: string): Promise<void>

  listRevisions(postId: string): Promise<PostRevision[]>
  getRevision(id: string): Promise<PostRevision | null>
  createRevision(post: AdminPost, note: string | null): Promise<void>

  listComments(status: CommentStatus): Promise<AdminComment[]>
  countComments(status: CommentStatus): Promise<number>
  getComment(id: string): Promise<AdminComment | null>
  updateComment(id: string, patch: CommentPatch, expiresAt: number | null): Promise<void>
  deleteComment(id: string): Promise<void>
  createAuthorReply(input: AuthorReplyInput): Promise<void>

  /** Newest first. */
  listTrailItems(status: TrailItemStatus): Promise<TrailItem[]>
  countTrailItems(status: TrailItemStatus): Promise<number>
  getTrailItem(id: string): Promise<TrailItem | null>
  /** Checked with `checkTrailItemChange`; throws `TrailItemChangeRefused` with its reasons. */
  updateTrailItem(id: string, patch: TrailItemPatch): Promise<void>
  deleteTrailItem(id: string): Promise<void>

  /** The source as stored; blank when it was never connected. */
  getSourceState<S extends PullSource>(source: S): Promise<SourceState<S>>
  /** Saves the account and its settings; another account starts again at its newest post. */
  saveSourceSettings<S extends PullSource>(source: S, input: SourceSettingsInput<S>): Promise<void>
  /** Runs one sync of the source now, the same run the hourly schedule makes. */
  syncSource(source: PullSource): Promise<SyncOutcome>
  /**
   * The YouTube channel the owner typed, asked of YouTube by the sync function, which holds the
   * API key: the web server never has it.
   */
  lookUpYouTubeChannel(query: string): Promise<ChannelLookup>

  getSettings(): Promise<SiteSettings>
  saveSettings(settings: SiteSettings): Promise<void>
}
