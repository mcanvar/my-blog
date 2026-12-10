import { a, defineData, type ClientSchema } from '@aws-amplify/backend'
import { commentGuard } from '../functions/comment-guard/resource'
import { publicReader } from '../functions/public-reader/resource'
import { trailSync } from '../functions/trail-sync/resource'

/**
 * Access model
 * - Models (Post, Comment, PostRevision, ExternalItem, SourceState): ADMINS group only.
 * - Visitors (identity pool guest role) only reach the custom queries below,
 *   served by the public-reader Lambda, which returns PUBLISHED posts with publishedAt <= now, APPROVED
 *   comments and APPROVED external items in the words of one trail. Drafts, scheduled posts,
 *   pending comments and pending or hidden external items never leave the API.
 * - submitComment runs the comment-guard Lambda (the only guest-facing writer). It reads and
 *   writes the tables directly with item-level IAM grants (backend.ts), not through this API.
 * - syncSource (ADMINS only) and an hourly schedule run the trail-sync Lambda, which writes
 *   external items as PENDING and source state the same way, to those two tables only.
 *   lookUpYouTubeChannel (ADMINS only) asks the same Lambda which channel the owner means: it holds
 *   the YouTube API key, which the web server never has.
 * - SiteSettings: guests may `get` the public fields; the reCAPTCHA threshold is admin-only.
 *
 * Fields used as index keys are plain strings (locale, comment and external item status).
 */
const schema = a.schema({
  PostStatus: a.enum(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED']),

  PostCover: a.customType({
    key: a.string().required(),
    alt: a.string().required(),
    width: a.integer(),
    height: a.integer(),
  }),
  FaqItem: a.customType({
    q: a.string().required(),
    a: a.string().required(),
  }),
  SourceLink: a.customType({
    title: a.string().required(),
    url: a.string().required(),
  }),

  Post: a
    .model({
      translationKey: a.string().required(),
      locale: a.string().required(),
      slug: a.string().required(),
      title: a.string().required(),
      seoTitle: a.string(),
      description: a.string().required(),
      tldr: a.string().array(),
      keyTakeaways: a.string().array(),
      content: a.string().required(),
      legacyHtml: a.string(),
      status: a.ref('PostStatus').required(),
      needsReview: a.boolean(),
      publishedAt: a.datetime(),
      tags: a.string().array(),
      cover: a.ref('PostCover'),
      faq: a.ref('FaqItem').array(),
      sources: a.ref('SourceLink').array(),
      readingMinutes: a.integer(),
      wordCount: a.integer(),
      noindex: a.boolean(),
      canonicalUrl: a.string(),
      commentsEnabled: a.boolean(),
      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .secondaryIndexes((index) => [
      index('locale').sortKeys(['publishedAt']).name('byLocale').queryField('listPostsByLocale'),
      index('slug').sortKeys(['locale']).name('bySlug').queryField('listPostsBySlug'),
      index('translationKey').name('byTranslationKey').queryField('listPostsByTranslationKey'),
    ])
    .authorization((allow) => [allow.group('ADMINS')]),

  Comment: a
    .model({
      postId: a.id().required(),
      postSlug: a.string(),
      postLocale: a.string(),
      postTitle: a.string(),
      parentId: a.id(),
      authorName: a.string().required(),
      body: a.string().required(),
      status: a.string().required(),
      isAuthorReply: a.boolean(),
      recaptchaScore: a.float(),
      ipHash: a.string(),
      moderatedAt: a.datetime(),
      expiresAt: a.integer(),
      createdAt: a.datetime(),
    })
    .secondaryIndexes((index) => [
      index('postId').sortKeys(['createdAt']).name('byPost').queryField('listCommentsByPost'),
      index('status').sortKeys(['createdAt']).name('byStatus').queryField('listCommentsByStatus'),
    ])
    .authorization((allow) => [allow.group('ADMINS')]),

  PostRevision: a
    .model({
      postId: a.id().required(),
      snapshot: a.json().required(),
      note: a.string(),
      createdAt: a.datetime(),
    })
    .secondaryIndexes((index) => [
      index('postId').sortKeys(['createdAt']).name('byPost').queryField('listRevisionsByPost'),
    ])
    .authorization((allow) => [allow.group('ADMINS')]),

  // An item from a connected source (Bluesky, YouTube, Google Photos, Google Maps). `id` is
  // `${source}:${externalId}`, set by the writer, so a re-sync updates instead of duplicating.
  ExternalItem: a
    .model({
      source: a.string().required(),
      externalId: a.string().required(),
      status: a.string().required(),
      occurredAt: a.datetime().required(),
      url: a.string(),
      lang: a.string(),
      size: a.string().required(),
      locales: a.string().array(),
      payload: a.json().required(),
      captions: a.json(),
      // The source's images copied to the site, by the key its source gives each one.
      copies: a.json(),
      approvedAt: a.datetime(),
      syncedAt: a.datetime(),
      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .secondaryIndexes((index) => [
      index('status')
        .sortKeys(['occurredAt'])
        .name('byStatus')
        .queryField('listExternalItemsByStatus'),
    ])
    .authorization((allow) => [allow.group('ADMINS')]),

  // A connected source: `id` is the source ('bluesky', 'youtube'). The account lives here, not in
  // the repository. The admin writes the settings; the trail-sync Lambda writes where it is in the
  // feed and what its last run did.
  SourceState: a
    .model({
      enabled: a.boolean().required(),
      config: a.json(),
      configuredAt: a.datetime(),
      cursor: a.string(),
      backfilledTo: a.string(),
      lastRunAt: a.datetime(),
      lastResult: a.json(),
      lastError: a.string(),
      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .authorization((allow) => [allow.group('ADMINS')]),

  SiteSettings: a
    .model({
      authorName: a.string(),
      authorJobTitle: a.string(),
      bioTr: a.string(),
      bioEn: a.string(),
      avatarUrl: a.string(),
      sameAs: a.string().array(),
      knowsAbout: a.string().array(),
      commentsEnabled: a.boolean(),
      commentsAutoCloseDays: a.integer(),
      recaptchaThreshold: a.float().authorization((allow) => [allow.group('ADMINS')]),
      blockedCrawlers: a.string().array(),
    })
    .authorization((allow) => [allow.group('ADMINS'), allow.guest().to(['get'])]),

  // ---- Public read shapes (custom types carry the auth of the query that returns them)
  PublicPostSummary: a.customType({
    id: a.id().required(),
    translationKey: a.string().required(),
    locale: a.string().required(),
    slug: a.string().required(),
    title: a.string().required(),
    description: a.string().required(),
    tags: a.string().array(),
    cover: a.ref('PostCover'),
    publishedAt: a.datetime(),
    updatedAt: a.datetime(),
    readingMinutes: a.integer(),
  }),
  PublicPostSummaryPage: a.customType({
    items: a.ref('PublicPostSummary').array(),
    nextToken: a.string(),
  }),
  PublicPost: a.customType({
    id: a.id().required(),
    translationKey: a.string().required(),
    locale: a.string().required(),
    slug: a.string().required(),
    title: a.string().required(),
    seoTitle: a.string(),
    description: a.string().required(),
    tldr: a.string().array(),
    keyTakeaways: a.string().array(),
    content: a.string().required(),
    tags: a.string().array(),
    cover: a.ref('PostCover'),
    faq: a.ref('FaqItem').array(),
    sources: a.ref('SourceLink').array(),
    readingMinutes: a.integer(),
    wordCount: a.integer(),
    noindex: a.boolean(),
    canonicalUrl: a.string(),
    commentsEnabled: a.boolean(),
    publishedAt: a.datetime(),
    createdAt: a.datetime(),
    updatedAt: a.datetime(),
  }),
  PublicComment: a.customType({
    id: a.id().required(),
    postId: a.id().required(),
    parentId: a.id(),
    authorName: a.string().required(),
    body: a.string().required(),
    createdAt: a.datetime(),
    isAuthorReply: a.boolean(),
  }),
  SubmitCommentResult: a.customType({
    ok: a.boolean().required(),
    code: a.string(),
  }),
  // An approved external item as one trail shows it. The payload is JSON text, so it has one
  // representation on the wire; no status, trails, other captions or timestamps.
  PublicTrailItem: a.customType({
    id: a.id().required(),
    source: a.string().required(),
    occurredAt: a.datetime().required(),
    href: a.string(),
    lang: a.string(),
    size: a.string().required(),
    payload: a.string().required(),
  }),
  PublicTrailItemPage: a.customType({
    items: a.ref('PublicTrailItem').array(),
    nextToken: a.string(),
  }),
  // One run of the sync: `result` is JSON text (counts by kind and reason, no post text).
  SyncRun: a.customType({
    source: a.string().required(),
    ran: a.boolean().required(),
    result: a.string(),
    error: a.string(),
  }),
  // The channel a lookup found, or why none: `reason` is input, no-key, not-found or failed.
  YouTubeChannelLookup: a.customType({
    ok: a.boolean().required(),
    channelId: a.string(),
    name: a.string(),
    handle: a.string(),
    reason: a.string(),
    error: a.string(),
  }),

  listPublishedPosts: a
    .query()
    .arguments({ locale: a.string().required(), limit: a.integer(), nextToken: a.string() })
    .returns(a.ref('PublicPostSummaryPage'))
    .authorization((allow) => [allow.guest(), allow.group('ADMINS')])
    .handler(a.handler.function(publicReader)),

  getPublishedPost: a
    .query()
    .arguments({ locale: a.string().required(), slug: a.string().required() })
    .returns(a.ref('PublicPost'))
    .authorization((allow) => [allow.guest(), allow.group('ADMINS')])
    .handler(a.handler.function(publicReader)),

  listApprovedComments: a
    .query()
    .arguments({ postId: a.id().required() })
    .returns(a.ref('PublicComment').array())
    .authorization((allow) => [allow.guest(), allow.group('ADMINS')])
    .handler(a.handler.function(publicReader)),

  listTrailItems: a
    .query()
    .arguments({ locale: a.string().required(), limit: a.integer(), nextToken: a.string() })
    .returns(a.ref('PublicTrailItemPage'))
    .authorization((allow) => [allow.guest(), allow.group('ADMINS')])
    .handler(a.handler.function(publicReader)),

  submitComment: a
    .mutation()
    .arguments({
      postId: a.id().required(),
      parentId: a.id(),
      authorName: a.string().required(),
      body: a.string().required(),
      recaptchaToken: a.string().required(),
      honeypot: a.string(),
      elapsedMs: a.integer(),
    })
    .returns(a.ref('SubmitCommentResult'))
    .authorization((allow) => [allow.guest()])
    .handler(a.handler.function(commentGuard)),

  // "Sync now" in the admin: one run of one source, the same the hourly schedule makes.
  syncSource: a
    .mutation()
    .arguments({ source: a.string().required() })
    .returns(a.ref('SyncRun'))
    .authorization((allow) => [allow.group('ADMINS')])
    .handler(a.handler.function(trailSync)),

  // The sources page: the YouTube channel the owner typed (an address, a handle or an id).
  lookUpYouTubeChannel: a
    .query()
    .arguments({ channel: a.string().required() })
    .returns(a.ref('YouTubeChannelLookup'))
    .authorization((allow) => [allow.group('ADMINS')])
    .handler(a.handler.function(trailSync)),
})

export type Schema = ClientSchema<typeof schema>

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
  // Errors only, without request bodies or headers.
  logging: {
    fieldLogLevel: 'error',
    excludeVerboseContent: true,
    retention: '1 month',
  },
})
