import type { CardSize, ExternalEntry } from '@/lib/trail'
import type { Locale } from '@/lib/types'

/** What every source's card receives. It renders inside `CardShell`, which owns the link. */
export interface ExternalCardProps<E extends ExternalEntry> {
  entry: E
  size: CardSize // from the packer; style with the at-* variants, not with this prop
  locale: Locale
  mediaBaseUrl?: string
  priority?: boolean
}
