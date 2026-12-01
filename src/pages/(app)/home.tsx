/**
 * Plans home — start a new outing plan or reopen one you created.
 * Friends join a plan by its link (/plan/:id), not from this list.
 */

import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuthProfileReady, useDisplayName, useMutations, useQuery } from 'deepspace'
import { SignInPrompt } from '@/components/SignInOverlay'
import { CalendarDays, ChevronRight, Clock, Lock, MapPin, Sparkles } from 'lucide-react'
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
  members: string
}

function todayPlus(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export default function HomePage() {
  const { isSignedIn, user } = useAuthProfileReady({ requireUser: true })

  if (!isSignedIn || !user) {
    return (
      <SignInPrompt
        eyebrow="Huddle"
        title="Plan the trip, not the group chat"
        subtitle="Sign in to start a plan, then share one link with your friends."
      />
    )
  }

  return <PlansDashboard userId={user.id} />
}

const VIBES = ['Outdoors', 'Cheap eats', 'Live music', 'Museums', 'Nightlife', 'Coffee & chill', 'Sports']
const BUDGETS: { label: string; value: string }[] = [
  { label: 'Any', value: '' },
  { label: '$25', value: '25' },
  { label: '$50', value: '50' },
  { label: '$100', value: '100' },
]

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border-2 px-3 py-1.5 text-sm font-medium transition-all active:scale-95 ${
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-primary'
      }`}
    >
      {children}
    </button>
  )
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
  const [vibes, setVibes] = useState<string[]>([])
  const [vibeExtra, setVibeExtra] = useState('')
  const [startTime, setStartTime] = useState('10:00')
  const [endTime, setEndTime] = useState('21:00')
  const [budget, setBudget] = useState('')
  const [customBudget, setCustomBudget] = useState(false)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming')

  const today = todayPlus(0)
  const upcoming = records.filter((r) => r.data.date >= today).sort((a, b) => a.data.date.localeCompare(b.data.date))
  const past = records.filter((r) => r.data.date < today)
  const shown = tab === 'upcoming' ? upcoming : past
  const lockedCount = upcoming.filter((r) => r.data.status === 'locked').length

  function toggleVibe(v: string) {
    setVibes((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]))
  }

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
        vibe: [...vibes, vibeExtra.trim()].filter(Boolean).join(', ').toLowerCase().slice(0, 120),
        hostName: displayName,
        weather: '',
        itinerary: '',
        startTime,
        endTime,
        status: 'open',
        emailedAt: '',
        planKey: '',
        budget: Math.max(0, Math.round(Number(budget) || 0)),
        members: JSON.stringify([userId]),
      })
      // The plan page subscribes by planKey so it receives only this plan.
      await putConfirmed(id, { planKey: id })
      navigate(`/plan/${id}`)
    } catch (err) {
      error('Could not create plan', err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  const firstName = displayName.split(/\s+/)[0]

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-6 sm:px-6">
      <header className="animate-rise relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#3d81e9] via-[#5f78e6] to-[#8b74e0] p-6 text-white shadow-xl shadow-primary/20 sm:p-8">
        <div className="pointer-events-none absolute -right-14 -top-16 h-56 w-56 rounded-full bg-[#ff97cf]/40" />
        <div className="pointer-events-none absolute -bottom-20 right-32 h-44 w-44 rounded-full bg-[#ffc447]/40" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-widest opacity-80">Your huddles</p>
          <h1 className="font-display mt-1 text-4xl font-bold sm:text-5xl">Hey {firstName}, where to next?</h1>
          <div className="mt-4 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-white/20 px-3 py-1">
              {upcoming.length} upcoming plan{upcoming.length === 1 ? '' : 's'}
            </span>
            {lockedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#ffc447] px-3 py-1 font-semibold text-[#1f2140]">
                <Lock className="h-3.5 w-3.5" /> {lockedCount} locked in
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[1fr_1.15fr]">
        <section className="animate-rise rounded-3xl border border-border bg-card p-6 shadow-sm" style={{ animationDelay: '60ms' }}>
          <h2 className="font-display text-2xl font-bold">Start a plan</h2>
          <p className="mb-5 mt-1 text-sm text-muted-foreground">
            Pick a city and a day, then share the link. Everyone pitches ideas and votes live.
          </p>
          <form onSubmit={onCreate} className="flex flex-col gap-5" data-testid="new-plan-form">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">What's the occasion?</Label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Saturday with the roommates"
                maxLength={80}
                required
                className="h-12 text-base"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="city" className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-primary" /> City
                </Label>
                <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Atlanta" maxLength={60} required />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="date" className="flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 text-primary" /> Date
                </Label>
                <Input id="date" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} required />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="start" className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-primary" /> From
                </Label>
                <Input id="start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="end">Until</Label>
                <Input id="end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
              </div>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Budget per person</legend>
              <div className="flex flex-wrap items-center gap-2">
                {BUDGETS.map((b) => (
                  <Chip
                    key={b.label}
                    active={!customBudget && budget === b.value}
                    onClick={() => {
                      setCustomBudget(false)
                      setBudget(b.value)
                    }}
                  >
                    {b.label}
                  </Chip>
                ))}
                <Chip active={customBudget} onClick={() => setCustomBudget(true)}>
                  Custom
                </Chip>
                {customBudget && (
                  <Input
                    aria-label="Custom budget per person in dollars"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={10000}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="$"
                    className="w-24"
                    autoFocus
                  />
                )}
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Vibe</legend>
              <div className="flex flex-wrap gap-2">
                {VIBES.map((v) => (
                  <Chip key={v} active={vibes.includes(v)} onClick={() => toggleVibe(v)}>
                    {v}
                  </Chip>
                ))}
              </div>
              <Input
                aria-label="Anything else about the vibe"
                value={vibeExtra}
                onChange={(e) => setVibeExtra(e.target.value)}
                placeholder="Anything else? e.g. rooftop views"
                maxLength={60}
              />
            </fieldset>

            <Button type="submit" disabled={!ready || saving} className="h-12 rounded-full text-base font-semibold">
              <Sparkles className="mr-2 h-4 w-4" />
              {saving ? 'Creating…' : 'Create plan'}
            </Button>
          </form>
        </section>

        <section className="animate-rise" style={{ animationDelay: '120ms' }}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="font-display text-2xl font-bold">Your plans</h2>
            <div className="flex rounded-full bg-muted p-1 text-sm" role="tablist">
              {(['upcoming', 'past'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`rounded-full px-3 py-1 font-medium capitalize transition-colors ${
                    tab === t ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t} {t === 'upcoming' ? upcoming.length : past.length}
                </button>
              ))}
            </div>
          </div>

          {status === 'loading' && (
            <div className="flex flex-col gap-3" aria-busy="true">
              {[0, 1].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
              ))}
            </div>
          )}

          {status === 'ready' && shown.length === 0 && (
            <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-border px-6 py-12 text-center">
              <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ecebfc] text-primary">
                <CalendarDays className="h-6 w-6" />
              </span>
              <p className="font-display text-lg font-bold">{tab === 'upcoming' ? 'Nothing planned yet' : 'No past plans'}</p>
              <p className="mt-1 max-w-xs text-sm text-muted-foreground">
                {tab === 'upcoming'
                  ? 'Start a plan, send the link to your group, and let Huddle do the rest.'
                  : 'Plans move here after their date passes.'}
              </p>
            </div>
          )}

          <ul className="flex flex-col gap-3">
            {shown.map((r, i) => (
              <li key={r.recordId} className="animate-rise" style={{ animationDelay: `${i * 50}ms` }}>
                <Link
                  to={`/plan/${r.recordId}`}
                  className="group flex items-center gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md"
                >
                  <DateTile iso={r.data.date} muted={tab === 'past'} />
                  <div className="min-w-0 flex-1">
                    <div className="font-display truncate text-lg font-bold">{r.data.title}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" /> {r.data.city}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> {r.data.startTime || '10:00'}–{r.data.endTime || '21:00'}
                      </span>
                      {r.data.budget > 0 && <span>under ${r.data.budget}</span>}
                    </div>
                  </div>
                  <StatusPill plan={r.data} />
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}

function StatusPill({ plan }: { plan: Plan }) {
  if (plan.status === 'locked') {
    return (
      <span className="hidden items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground sm:inline-flex">
        <Lock className="h-3 w-3" /> Locked in
      </span>
    )
  }
  if (plan.itinerary) {
    return <span className="hidden rounded-full bg-[#ffc447] px-2.5 py-1 text-xs font-semibold text-[#1f2140] sm:inline">Planned</span>
  }
  return <span className="hidden rounded-full bg-[#ecebfc] px-2.5 py-1 text-xs font-semibold text-[#2b2a6b] sm:inline">Voting</span>
}

function DateTile({ iso, muted }: { iso: string; muted?: boolean }) {
  const d = new Date(`${iso}T12:00:00`)
  const valid = !Number.isNaN(d.getTime())
  return (
    <div
      className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl text-white ${
        muted ? 'bg-[#b8b9cc]' : 'bg-gradient-to-br from-[#3d81e9] via-[#5f78e6] to-[#8b74e0]'
      }`}
    >
      <span className="text-[10px] font-semibold uppercase opacity-90">
        {valid ? d.toLocaleDateString(undefined, { weekday: 'short' }) : ''}
      </span>
      <span className="font-display text-2xl font-bold leading-none">{valid ? d.getDate() : '?'}</span>
      <span className="text-[10px] font-semibold uppercase opacity-90">
        {valid ? d.toLocaleDateString(undefined, { month: 'short' }) : ''}
      </span>
    </div>
  )
}
