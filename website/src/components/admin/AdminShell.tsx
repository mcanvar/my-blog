'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import {
  ChatIcon,
  DocIcon,
  ExternalIcon,
  GearIcon,
  GridIcon,
  ImageIcon,
  LogoMark,
  SourcesIcon,
  TrailIcon,
} from '../icons'

/** What waits for approval: a count beside the entry. */
type Badge = 'comments' | 'timeline'

interface NavItem {
  href: string
  label: string
  icon: typeof GridIcon
  exact?: boolean
  badge?: Badge
}

const nav: NavItem[] = [
  { href: '/admin', label: 'Dashboard', icon: GridIcon, exact: true },
  { href: '/admin/posts', label: 'Posts', icon: DocIcon },
  { href: '/admin/comments', label: 'Comments', icon: ChatIcon, badge: 'comments' },
  { href: '/admin/timeline', label: 'Timeline', icon: TrailIcon, badge: 'timeline' },
  { href: '/admin/sources', label: 'Sources', icon: SourcesIcon },
  { href: '/admin/media', label: 'Media', icon: ImageIcon },
  { href: '/admin/settings', label: 'Settings', icon: GearIcon },
]

export function AdminShell({
  email,
  pendingComments,
  pendingTimeline,
  signOutHref,
  children,
}: {
  email: string
  pendingComments: number
  /** Items from connected sources waiting for approval. */
  pendingTimeline: number
  /** /api/auth/sign-out ends the Cognito session and clears the HttpOnly cookies. */
  signOutHref: string
  children: ReactNode
}) {
  const pathname = usePathname()
  const badges: Record<Badge, number> = { comments: pendingComments, timeline: pendingTimeline }

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[13.5rem_1fr]">
      <aside className="flex flex-col gap-1 bg-nature-darker p-4 text-nature-light md:sticky md:top-0 md:h-dvh">
        <Link href="/admin" className="mb-5 flex items-center gap-2.5">
          <LogoMark size={30} />
          <span>
            <span className="block text-sm font-bold text-white">mcanvar</span>
            <span className="block text-[0.65rem]">admin · us-east-1</span>
          </span>
        </Link>
        <nav aria-label="Admin" className="flex gap-1 overflow-x-auto md:flex-col">
          {nav.map((item) => {
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href)
            const Icon = item.icon
            const count = item.badge ? badges[item.badge] : 0
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm whitespace-nowrap transition hover:bg-white/5 aria-[current=page]:bg-nature-dark aria-[current=page]:text-white"
              >
                <Icon size={18} />
                {item.label}
                {count > 0 && (
                  <span className="ml-auto rounded-full bg-amber-300 px-1.5 text-[0.65rem] font-bold text-nature-darker">
                    {count}
                  </span>
                )}
              </Link>
            )
          })}
        </nav>
        <div className="mt-auto hidden flex-col gap-2 border-t border-white/10 pt-4 text-xs md:flex">
          <a
            href="/"
            target="_blank"
            rel="noopener"
            className="flex items-center gap-1.5 hover:text-white"
          >
            View site <ExternalIcon size={12} />
          </a>
          <span className="truncate" title={email}>
            {email}
          </span>
          <span>ADMINS · MFA</span>
          <a href={signOutHref} className="self-start underline hover:text-white">
            Sign out
          </a>
        </div>
      </aside>
      <main id="main" className="min-w-0">
        {children}
      </main>
    </div>
  )
}
