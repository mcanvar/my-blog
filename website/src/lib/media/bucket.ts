import 'server-only'
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  type S3Client,
} from '@aws-sdk/client-s3'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
import { MEDIA_CACHE_CONTROL } from '../content/media'
import { getDataSource } from '../data/source'
import { MAX_UPLOAD_BYTES } from './paths'
import { adminMediaBucket } from './s3'

/*
 * The media bucket as the admin uses it. With fixtures it is an in-memory stand-in that keeps the
 * same rules (src/lib/data/fixtures/media-bucket.ts), so uploads and copies run without AWS.
 */

export interface PresignedPost {
  url: string
  fields: Record<string, string>
}

/** What `peek` reads of a stored object. */
export interface StoredObject {
  contentType: string | null
  cacheControl: string | null
  /** The whole object's size in bytes. */
  size: number
  /** Its first bytes. */
  head: Uint8Array
}

export interface MediaObject {
  path: string
  size: number | null
  lastModified: string | null
}

export interface MediaBucket {
  /** One file under media/, WebP only, at most 10 MB, with the immutable cache header, 5 minutes. */
  presign(path: string): Promise<PresignedPost>
  /** The object at `path` and its first `bytes` bytes; null when it is not there. */
  peek(path: string, bytes: number): Promise<StoredObject | null>
  list(prefix: string): Promise<MediaObject[]>
  remove(paths: string[]): Promise<void>
}

const keyOf = (path: string) => path.replace(/^\//, '')

const isMissing = (error: unknown) => {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } }
  return (
    e?.name === 'NoSuchKey' ||
    e?.name === 'NotFound' ||
    e?.name === 'AccessDenied' ||
    e?.$metadata?.httpStatusCode === 404 ||
    e?.$metadata?.httpStatusCode === 403
  )
}

export function s3MediaBucket(client: S3Client, bucket: string): MediaBucket {
  return {
    async presign(path) {
      const post = await createPresignedPost(client, {
        Bucket: bucket,
        Key: keyOf(path),
        Conditions: [
          ['content-length-range', 1, MAX_UPLOAD_BYTES],
          ['eq', '$Content-Type', 'image/webp'],
          ['eq', '$Cache-Control', MEDIA_CACHE_CONTROL],
        ],
        Fields: { 'Content-Type': 'image/webp', 'Cache-Control': MEDIA_CACHE_CONTROL },
        Expires: 300,
      })
      return { url: post.url, fields: post.fields }
    },
    async peek(path, bytes) {
      try {
        const object = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: keyOf(path), Range: `bytes=0-${bytes - 1}` })
        )
        const head = object.Body ? await object.Body.transformToByteArray() : new Uint8Array()
        const total = /\/(\d+)$/.exec(object.ContentRange ?? '')?.[1]
        return {
          contentType: object.ContentType ?? null,
          cacheControl: object.CacheControl ?? null,
          size: total ? Number(total) : (object.ContentLength ?? head.byteLength),
          head,
        }
      } catch (error) {
        if (isMissing(error)) return null
        throw error
      }
    },
    async list(prefix) {
      const objects: MediaObject[] = []
      let token: string | undefined
      do {
        const page = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: keyOf(prefix),
            ContinuationToken: token,
          })
        )
        for (const object of page.Contents ?? []) {
          objects.push({
            path: `/${object.Key ?? ''}`,
            size: object.Size ?? null,
            lastModified: object.LastModified?.toISOString() ?? null,
          })
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined
      } while (token)
      return objects
    },
    async remove(paths) {
      for (let i = 0; i < paths.length; i += 1000) {
        const result = await client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: {
              Objects: paths.slice(i, i + 1000).map((p) => ({ Key: keyOf(p) })),
              Quiet: true,
            },
          })
        )
        if (result.Errors?.length) {
          const failed = result.Errors.map((e) => `${e.Key}: ${e.Code}`).join(', ')
          throw new Error(`Could not delete ${failed}`)
        }
      }
    },
  }
}

/**
 * The bucket, signed with the admin's own credentials: one identity-pool request per call, so an
 * action asks for it once and uses it for everything it does.
 */
export async function mediaBucket(): Promise<MediaBucket> {
  if (getDataSource() === 'fixtures')
    return (await import('../data/fixtures/media-bucket')).fixtureMediaBucket
  const { client, bucket } = await adminMediaBucket()
  return s3MediaBucket(client, bucket)
}
