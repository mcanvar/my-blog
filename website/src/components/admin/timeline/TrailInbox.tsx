'use client'

import { useState } from 'react'
import type { TrailItem } from '@/lib/trail/item'
import type { Locale } from '@/lib/types'
import { EmptyState } from '../ui'
import { InboxItem } from './InboxItem'
import type { CardMessages } from './types'

const STATUS_ID = 'timeline-status'
const headingId = (item: TrailItem) => `item-${item.id}`

/**
 * One page of one status. Changes are announced in a live region; an item that leaves the list
 * hands the focus to its neighbour, or to the announcement when it was the last one.
 */
export function TrailInbox({
  items,
  empty,
  messages,
  mediaBaseUrl,
}: {
  items: TrailItem[]
  empty: string
  messages: Record<Locale, CardMessages>
  mediaBaseUrl?: string
}) {
  const [announcement, setAnnouncement] = useState('')

  function done(item: TrailItem, message: string, left: boolean) {
    setAnnouncement(message)
    if (!left) return
    const index = items.findIndex((i) => i.id === item.id)
    const next = items[index + 1] ?? items[index - 1]
    document.getElementById(next ? headingId(next) : STATUS_ID)?.focus()
  }

  return (
    <>
      <p
        id={STATUS_ID}
        role="status"
        tabIndex={-1}
        className={announcement ? 'text-sm font-semibold' : 'sr-only'}
      >
        {announcement}
      </p>
      {items.length === 0 ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) => (
            <InboxItem
              key={item.id}
              item={item}
              messages={messages}
              mediaBaseUrl={mediaBaseUrl}
              headingId={headingId(item)}
              onDone={done}
            />
          ))}
        </ul>
      )}
    </>
  )
}
