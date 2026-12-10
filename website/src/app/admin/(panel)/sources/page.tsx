import { BlueskySource } from '@/components/admin/sources/BlueskySource'
import { YouTubeSource } from '@/components/admin/sources/YouTubeSource'
import { PageHeader } from '@/components/admin/ui'
import { adminRepository } from '@/lib/data/admin'

export const metadata = { title: 'Sources' }

export default async function SourcesPage() {
  const repo = await adminRepository()
  const [bluesky, youtube] = await Promise.all([
    repo.getSourceState('bluesky'),
    repo.getSourceState('youtube'),
  ])
  return (
    <>
      <PageHeader title="Sources" />
      <div className="flex flex-col gap-8 p-4 md:p-6">
        <p className="max-w-prose text-sm text-fern">
          A connected source brings its posts and videos into the timeline inbox as pending, every
          hour and when you sync it here. Nothing reaches a trail until you approve it, and the sync
          never changes what you decided about an item.
        </p>
        <BlueskySource state={bluesky} />
        <YouTubeSource state={youtube} />
      </div>
    </>
  )
}
