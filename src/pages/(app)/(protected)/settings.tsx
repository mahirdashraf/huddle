/**
 * Profile — reached at /settings. Auth is enforced by (protected)/_layout.tsx.
 * Stats are live counts of the signed-in user's own records.
 */

import { Link } from 'react-router-dom'
import { signOut, useQuery, useUser } from 'deepspace'
import { CalendarHeart, LogOut, Mail, MessageSquarePlus, PartyPopper, ThumbsUp, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui'

export default function SettingsPage() {
  const { user } = useUser()
  const me = user?.id ?? ''
  const plans = useQuery('plans', { where: { createdBy: me } })
  const ideas = useQuery('ideas', { where: { createdBy: me } })
  const votes = useQuery('votes', { where: { createdBy: me } })
  const going = useQuery('rsvps', { where: { createdBy: me, status: 'going' } })

  const name = user?.name || user?.email?.split('@')[0] || 'You'
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')

  const stats: { icon: LucideIcon; label: string; value: number; tint: string }[] = [
    { icon: CalendarHeart, label: 'Plans hosted', value: plans.records.length, tint: 'bg-[#dbe8fc]' },
    { icon: MessageSquarePlus, label: 'Ideas pitched', value: ideas.records.length, tint: 'bg-[#fde4f2]' },
    { icon: ThumbsUp, label: 'Votes cast', value: votes.records.length, tint: 'bg-[#ecebfc]' },
    { icon: PartyPopper, label: "Plans you're in", value: going.records.length, tint: 'bg-[#fff1c7]' },
  ]

  return (
    <div className="min-h-full text-foreground">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6">
        <section className="animate-rise relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#3d81e9] via-[#5f78e6] to-[#8b74e0] p-6 text-white shadow-xl shadow-primary/20 sm:p-8">
          <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#ff97cf]/40" />
          <div className="pointer-events-none absolute -bottom-16 right-28 h-40 w-40 rounded-full bg-[#ffc447]/40" />
          <div className="relative flex flex-wrap items-center gap-5">
            <span className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white/70 bg-[#ffc447] font-display text-3xl font-bold text-[#1f2140]">
              {initials || '?'}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-widest opacity-80">Your profile</p>
              <h1 className="font-display truncate text-4xl font-bold">{name}</h1>
              <p className="truncate text-sm opacity-90">{user?.email ?? ''}</p>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Your activity">
          {stats.map((s, i) => (
            <div
              key={s.label}
              className="animate-rise rounded-2xl border border-border bg-card p-4 shadow-sm"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <span className={`mb-3 flex h-9 w-9 items-center justify-center rounded-xl ${s.tint}`}>
                <s.icon className="h-4 w-4 text-[#1f2140]" />
              </span>
              <p className="font-display text-3xl font-bold leading-none">{s.value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="font-display flex items-center gap-2 text-xl font-bold">
            <Mail className="h-5 w-5 text-primary" /> How your email is used
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Other people in a plan only ever see your name. Your email is used for one thing: when a host locks in a
            plan you said you're in for, Huddle emails you the final schedule. Nobody else on the plan sees your
            address.
          </p>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/home" className="text-sm font-medium text-primary hover:underline">
            ← Back to your plans
          </Link>
          <Button variant="outline" onClick={() => signOut()}>
            <LogOut className="mr-2 h-4 w-4" /> Sign out
          </Button>
        </div>
      </div>
    </div>
  )
}
