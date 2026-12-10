import { MediaLibrary } from '@/components/admin/MediaLibrary'
import { PageHeader } from '@/components/admin/ui'
import { hasBackend } from '@/lib/amplify/outputs'
import { getDataSource, isFixtureAdminAllowed } from '@/lib/data/source'

export const metadata = { title: 'Media' }

export default function MediaPage() {
  // With fixtures in `next dev`, uploads go to the in-memory stand-in for the bucket.
  const enabled = isFixtureAdminAllowed() || (getDataSource() === 'amplify' && hasBackend)
  return (
    <>
      <PageHeader title="Media" />
      <div className="p-6">
        <MediaLibrary enabled={enabled} />
      </div>
    </>
  )
}
