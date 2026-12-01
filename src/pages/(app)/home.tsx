/**
 * Plans home — start a new outing plan or reopen one you created.
 * Friends join a plan by its link (/plan/:id), not from this list.
 */

import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuthProfileReady, useDisplayName, useMutations, useQuery } from 'deepspace'
import { SignInOverlay, SIGN_IN_HINT } from '@/components/SignInOverlay'
import { Button, Input, Label, useToast } from '@/components/ui'

interface Plan {
  title: string
  city: string
  date: string
  vibe: string
  hostName: string
  weather: string
  itinerary: string
  startTime: string
  endTime: string
  status: string
  emailedAt: string
  planKey: string
  budget: number
}

function todayPlus(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export default function HomePage() {
  const { isSignedIn, user } = useAuthProfileReady({ requireUser: true })
  const [showAuth, setShowAuth] = useState(false)

  if (!isSignedIn || !user) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-24 text-center">
        <h1 className="font-display text-4xl font-bold">Plan an outing together</h1>
        <p className="text-muted-foreground">
          Sign in to start a plan, then share the link with your friends.
        </p>
        <Button onClick={() => setShowAuth(true)}>Sign in</Button>
        <p className="max-w-sm text-xs text-muted-foreground">{SIGN_IN_HINT}</p>
        {showAuth && <SignInOverlay onClose={() => setShowAuth(false)} />}
      </div>
    )
  }

  return <PlansDashboard userId={user.id} />
}

function PlansDashboard({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const displayName = useDisplayName() ?? 'Someone'
  const { error } = useToast()
  const { createConfirmed, putConfirmed, ready } = useMutations<Plan>('plans')
  const { records, status } = useQuery<Plan>('plans', {
    where: { createdBy: userId },
    orderBy: 'createdAt',
    orderDir: 'desc',
  })

  const [title, setTitle] = useState('')
  const [city, setCity] = useState('')
  const [date, setDate] = useState(todayPlus(2))
  const [vibe, setVibe] = useState('')
  const [startTime, setStartTime] = useState('10:00')
  const [endTime, setEndTime] = useState('21:00')
  const [budget, setBudget] = useState('')
  const [saving, setSaving] = useState(false)

  async function onCreate(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || !city.trim() || !date) return
    if (startTime >= endTime) {
      error('Check the times', 'The day has to end after it starts.')
      return
    }
    setSaving(true)
    try {
      const id = await createConfirmed({
        title: title.trim(),
        city: city.trim(),
        date,
        vibe: vibe.trim(),
        hostName: displayName,
        weather: '',
        itinerary: '',
        startTime,
        endTime,
        status: 'open',
        emailedAt: '',
        planKey: '',
        budget: Math.max(0, Math.round(Number(budget) || 0)),
      })
      // The plan page subscribes by planKey so it receives only this plan.
      await putConfirmed(id, { planKey: id })
      navigate(`/plan/${id}`)
    } catch (err) {
      error('Could not create plan', err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-10 px-6 py-10 md:grid-cols-[1fr_1.2fr]">
      <section className="animate-rise rounded-3xl border border-border bg-card p-6 shadow-sm">
        <h1 className="font-display mb-1 text-3xl font-bold">Start a plan</h1>
        <p className="mb-6 text-sm text-muted-foreground">
          Pick a city and a day. Everyone you share it with can pitch ideas and vote live.
        </p>
        <form onSubmit={onCreate} className="flex flex-col gap-4" data-testid="new-plan-form">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="title">What's the occasion?</Label>
            <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Saturday with the roommates" maxLength={80} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="city">City</Label>
            <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Atlanta" maxLength={60} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="date">Date</Label>
            <Input id="date" type="date" value={date} min={todayPlus(0)} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="start">From</Label>
              <Input id="start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="end">Until</Label>
              <Input id="end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="budget">Budget per person (optional)</Label>
            <Input id="budget" type="number" inputMode="numeric" min={0} max={10000} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="$ no limit" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="vibe">Vibe (optional)</Label>
            <Input id="vibe" value={vibe} onChange={(e) => setVibe(e.target.value)} placeholder="cheap eats, outdoors, live music" maxLength={80} />
          </div>
          <Button type="submit" disabled={!ready || saving}>
            {saving ? 'Creating…' : 'Create plan'}
          </Button>
        </form>
      </section>

      <section>
        <h2 className="font-display mb-4 text-2xl font-bold">Your plans</h2>
        {status === 'loading' && <p className="text-sm text-muted-foreground">Loading…</p>}
        {status === 'ready' && records.length === 0 && (
          <p className="text-sm text-muted-foreground">No plans yet. Make one on the left.</p>
        )}
        <ul className="flex flex-col gap-3">
          {records.map((r) => (
            <li key={r.recordId}>
              <Link
                to={`/plan/${r.recordId}`}
                className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md"
              >
                <DateTile iso={r.data.date} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{r.data.title}</div>
                  <div className="text-sm text-muted-foreground">
                    {r.data.city}
                    {r.data.vibe ? ` · ${r.data.vibe}` : ''}
                  </div>
                </div>
                {r.data.status === 'locked' ? (
                  <span className="rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground">Locked in</span>
                ) : r.data.itinerary && (
                  <span className="rounded-full bg-[#ffc447] text-[#1f2140] px-2.5 py-1 text-xs font-semibold">Planned</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function DateTile({ iso }: { iso: string }) {
  const d = new Date(`${iso}T12:00:00`)
  const valid = !Number.isNaN(d.getTime())
  return (
    <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-gradient-to-br from-[#3d81e9] via-[#5f78e6] to-[#8b74e0] text-primary-foreground">
      <span className="text-[10px] font-semibold uppercase">{valid ? d.toLocaleDateString(undefined, { month: 'short' }) : ''}</span>
      <span className="text-xl font-bold leading-none">{valid ? d.getDate() : '?'}</span>
    </div>
  )
}
