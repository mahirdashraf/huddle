/**
 * A single plan, shared by link. Ideas and votes are live records, so every
 * friend on this page sees new ideas and vote counts as they happen. The
 * three buttons call server actions that write weather, web-found places and
 * the AI itinerary back into records — those updates arrive the same way.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { useAuthProfileReady, useDisplayName, useMutations, useQuery } from 'deepspace'
import { SignInOverlay, SIGN_IN_HINT } from '@/components/SignInOverlay'
import {
  CalendarPlus,
  Check,
  Cloud,
  Lock,
  Mail,
  Unlock,
  CloudRain,
  CloudSnow,
  CloudSun,
  Crown,
  ExternalLink,
  Link2,
  Search,
  Sparkles,
  Sun,
  ThumbsUp,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { Badge, Button, Input, Textarea, useToast } from '@/components/ui'
import { callAction } from '@/lib/callAction'
import { googleCalendarUrl } from '@/lib/calendar'
import { PlanMap, type MapPin } from '@/components/PlanMap'
import type { WeatherSummary } from '../../../actions'

interface Plan {
  title: string
  city: string
  date: string
  vibe: string
  hostName: string
  weather: string
  itinerary: string
  startTime?: string
  endTime?: string
  status?: string
  emailedAt?: string
  planKey?: string
  budget?: number
  itineraryCost?: number
}

interface Idea {
  planId: string
  title: string
  note: string
  url: string
  source: string
  authorName: string
  cost?: string
  costUsd?: number
  costSource?: string
  lat?: number
  lon?: number
}

interface Vote {
  planId: string
  ideaId: string
  voterName: string
}

interface Rsvp {
  planId: string
  status: RsvpStatus
  name: string
}

type RsvpStatus = 'going' | 'maybe' | 'out'

const RSVP_OPTIONS: { value: RsvpStatus; label: string }[] = [
  { value: 'going', label: "I'm in" },
  { value: 'maybe', label: 'Maybe' },
  { value: 'out', label: "Can't make it" },
]

type Busy = null | 'weather' | 'search' | 'itinerary' | 'auto' | 'email' | 'locate'

const AVATAR_COLORS = ['#ffc447', '#ff97cf', '#b1abf0', '#8ec1ff', '#ffd98a', '#f7b6dd']

export default function PlanPage() {
  const { id } = useParams<{ id: string }>()
  const { isSignedIn, user, isLoaded } = useAuthProfileReady({ requireUser: true })
  const [showAuth, setShowAuth] = useState(false)

  if (!isLoaded) return null
  if (!isSignedIn || !user) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-24 text-center">
        <h1 className="font-display text-3xl font-bold">You've been invited to a plan</h1>
        <p className="text-muted-foreground">Sign in to see the ideas and vote.</p>
        <Button onClick={() => setShowAuth(true)}>Sign in</Button>
        <p className="max-w-sm text-xs text-muted-foreground">{SIGN_IN_HINT}</p>
        {showAuth && <SignInOverlay onClose={() => setShowAuth(false)} />}
      </div>
    )
  }
  if (!id) return null
  return <PlanView planId={id} userId={user.id} />
}

function PlanView({ planId, userId }: { planId: string; userId: string }) {
  const displayName = useDisplayName() ?? 'Someone'
  const toast = useToast()
  const [busy, setBusy] = useState<Busy>(null)
  const [autoStep, setAutoStep] = useState<string | null>(null)
  // Idea picked by clicking its map pin; the list narrows to just that idea.
  const [selectedIdea, setSelectedIdea] = useState<string | null>(null)

  // Live queries filter on data columns, not the record id, so each plan
  // carries its own id in planKey and this page subscribes to just that one.
  const plansQ = useQuery<Plan>('plans', { where: { planKey: planId } })
  const [keyCheck, setKeyCheck] = useState<'idle' | 'pending' | 'done'>('idle')
  const ideasQ = useQuery<Idea>('ideas', { where: { planId }, orderBy: 'createdAt', orderDir: 'asc' })
  const votesQ = useQuery<Vote>('votes', { where: { planId } })
  const ideaMut = useMutations<Idea>('ideas')
  const voteMut = useMutations<Vote>('votes')
  const rsvpQ = useQuery<Rsvp>('rsvps', { where: { planId } })
  const rsvpMut = useMutations<Rsvp>('rsvps')
  const planMut = useMutations<Plan>('plans')

  const plan = plansQ.records.find((r) => r.recordId === planId)

  // Plans made before planKey existed get it backfilled on first open.
  useEffect(() => {
    if (plansQ.status !== 'ready' || plan || keyCheck !== 'idle') return
    setKeyCheck('pending')
    void callAction('ensurePlanKey', { planId }).then(() => setKeyCheck('done'))
  }, [plansQ.status, plan, keyCheck, planId])


  const { ranked, maxVotes, people } = useMemo(() => {
    const byIdea = new Map<string, { count: number; names: string[]; mine: string | null }>()
    const names = new Set<string>()
    for (const v of votesQ.records) {
      const entry = byIdea.get(v.data.ideaId) ?? { count: 0, names: [], mine: null }
      entry.count++
      entry.names.push(v.data.voterName)
      names.add(v.data.voterName)
      if (v.createdBy === userId) entry.mine = v.recordId
      byIdea.set(v.data.ideaId, entry)
    }
    for (const i of ideasQ.records) if (i.data.source === 'member') names.add(i.data.authorName)
    const list = ideasQ.records
      .map((r) => ({ record: r, votes: byIdea.get(r.recordId) ?? { count: 0, names: [], mine: null } }))
      .sort((a, b) => b.votes.count - a.votes.count)
    return { ranked: list, maxVotes: Math.max(1, ...list.map((x) => x.votes.count)), people: [...names] }
  }, [ideasQ.records, votesQ.records, userId])

  async function run(kind: Exclude<Busy, null>, name: string, okMessage: (d: Record<string, unknown>) => string) {
    setBusy(kind)
    const res = await callAction<Record<string, unknown>>(name, { planId }, { timeoutMs: 60_000 })
    setBusy(null)
    if (res.success) toast.success(okMessage(res.data))
    else toast.error('Something went wrong', res.error)
  }

  /** One click: find places if the list is thin, check weather, then draft. */
  async function planForMe() {
    setBusy('auto')
    const steps: { name: string; label: string; skip?: boolean }[] = [
      { name: 'suggestPlaces', label: 'Finding places', skip: ideasQ.records.length >= 3 },
      { name: 'fetchWeather', label: 'Checking the weather' },
      { name: 'draftItinerary', label: 'Drafting the day' },
    ]
    for (const step of steps) {
      if (step.skip) continue
      setAutoStep(step.label)
      const res = await callAction<Record<string, unknown>>(step.name, { planId }, { timeoutMs: 60_000 })
      if (!res.success) {
        setBusy(null)
        setAutoStep(null)
        toast.error(`${step.label} failed`, res.error)
        return
      }
    }
    setBusy(null)
    setAutoStep(null)
    toast.success('Your day is planned', 'Vote and redraft any time.')
  }

  function toggleVote(ideaId: string, mine: string | null) {
    if (mine) void voteMut.remove(mine)
    else void voteMut.create({ planId, ideaId, voterName: displayName })
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast.success('Invite link copied', 'Send it to your friends.')
    } catch (err) {
      toast.error('Could not copy link', err instanceof Error ? err.message : String(err))
    }
  }

  if (plansQ.status === 'loading' || (!plan && keyCheck !== 'done')) {
    return <p className="p-10 text-center text-muted-foreground">Loading plan…</p>
  }
  if (!plan) {
    return <p className="p-10 text-center text-muted-foreground">This plan doesn't exist or was deleted.</p>
  }

  const weather = parseWeather(plan.data.weather)
  const isHost = plan.createdBy === userId
  const locked = plan.data.status === 'locked'
  const startTime = plan.data.startTime || '10:00'
  const endTime = plan.data.endTime || '21:00'
  const budget = plan.data.budget ?? 0
  const mapPins: MapPin[] = ranked
    .filter(({ record }) => typeof record.data.lat === 'number' && typeof record.data.lon === 'number')
    .map(({ record }) => ({
      id: record.recordId,
      rank: ranked.findIndex((r) => r.record.recordId === record.recordId) + 1,
      title: record.data.title,
      lat: record.data.lat as number,
      lon: record.data.lon as number,
      top: record.recordId === (ranked[0]?.votes.count ? ranked[0].record.recordId : null),
    }))
  const unlocated = ranked.length - mapPins.length
  const focused = selectedIdea ? ranked.find((r) => r.record.recordId === selectedIdea) : undefined

  function selectIdea(id: string | null) {
    setSelectedIdea((current) => (id === current ? null : id))
    document.getElementById('ideas-heading')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  function setBudget(value: string) {
    const next = Math.max(0, Math.round(Number(value) || 0))
    if (next !== budget) void planMut.put(planId, { budget: next })
  }

  function locate() {
    void run('locate', 'enrichIdeas', (d) => `Pinned ${d.located ?? 0} places on the map`)
  }

  const myRsvp = rsvpQ.records.find((r) => r.createdBy === userId)
  const going = rsvpQ.records.filter((r) => r.data.status === 'going')

  function setRsvp(status: RsvpStatus) {
    if (myRsvp) void rsvpMut.put(myRsvp.recordId, { status, name: displayName })
    else void rsvpMut.create({ planId, status, name: displayName })
  }

  function setLocked(next: boolean) {
    planMut.putConfirmed(planId, { status: next ? 'locked' : 'open' }).then(
      () => toast.success(next ? 'Plan locked in' : 'Plan reopened', next ? 'Friends can now RSVP.' : 'Voting is open again.'),
      (err: unknown) => toast.error('Could not update plan', err instanceof Error ? err.message : String(err)),
    )
  }

  function setWindow(patch: { startTime?: string; endTime?: string }) {
    const next = { startTime, endTime, ...patch }
    if (!next.startTime || !next.endTime) return
    if (next.startTime >= next.endTime) {
      toast.error('Check the times', 'The day has to end after it starts.')
      return
    }
    void planMut.put(planId, patch)
  }
  const topId = ranked[0] && ranked[0].votes.count > 0 ? ranked[0].record.recordId : null

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-6 sm:px-6">
      <header className="animate-rise relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#3d81e9] via-[#5f78e6] to-[#8b74e0] p-6 text-primary-foreground shadow-xl shadow-primary/20 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[#ff97cf]/40" />
        <div className="pointer-events-none absolute -bottom-20 right-24 h-48 w-48 rounded-full bg-[#ffc447]/40" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest opacity-80">
              {formatDate(plan.data.date)} · {plan.data.city}
            </p>
            <h1 className="font-display mt-1 text-4xl font-bold sm:text-5xl" data-testid="plan-title">
              {plan.data.title}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              {plan.data.vibe && <span className="rounded-full bg-white/20 px-3 py-1">{plan.data.vibe}</span>}
              <span className="rounded-full bg-white/20 px-3 py-1">{startTime}–{endTime}</span>
              {budget > 0 && <span className="rounded-full bg-white/20 px-3 py-1">under ${budget} / person</span>}
              <span className="rounded-full bg-white/20 px-3 py-1">hosted by {plan.data.hostName}</span>
              {locked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#ffc447] px-3 py-1 font-semibold text-[#1f2140]">
                  <Lock className="h-3.5 w-3.5" /> Locked in · {going.length} going
                </span>
              )}
              {weather?.available && (
                <span className="rounded-full bg-white/20 px-3 py-1">
                  {weather.high}° / {weather.low}°F
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-3">
            {people.length > 0 && (
              <div className="flex items-center gap-2">
                <AvatarStack names={people} ring="border-[#5f78e6]" />
                <span className="text-xs opacity-90">{people.length} in the huddle</span>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                onClick={planForMe}
                disabled={busy !== null || locked}
                className="bg-[#ffc447] font-semibold text-[#1f2140] hover:bg-[#ffd36f]"
              >
                <Sparkles className="mr-2 h-4 w-4" />
                {busy === 'auto' ? `${autoStep ?? 'Working'}…` : 'Plan it for me'}
              </Button>
              <Button onClick={copyInvite} className="bg-white text-primary hover:bg-white/90">
                <Link2 className="mr-2 h-4 w-4" /> Copy invite link
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[1.45fr_1fr]">
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="ideas-heading" className="font-display scroll-mt-4 text-2xl font-bold">
              Ideas <span className="text-muted-foreground">{ranked.length}</span>
            </h2>
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null || locked}
              onClick={() => run('search', 'suggestPlaces', (d) => `Added ${d.added ?? 0} places from the web`)}
            >
              <Search className="mr-2 h-4 w-4" />
              {busy === 'search' ? 'Searching the web…' : `Find places in ${plan.data.city}`}
            </Button>
          </div>

          <AddIdeaForm
            disabled={!ideaMut.ready || locked}
            onAdd={(title, note) => {
              void ideaMut
                .createConfirmed({ planId, title, note, url: '', source: 'member', authorName: displayName })
                .then(() => callAction<{ located: number }>('enrichIdeas', { planId }))
                .then((r) => {
                  if (!r.success) toast.error('Could not look up price or map pin', r.error)
                })
                .catch((err: unknown) => toast.error('Could not add idea', err instanceof Error ? err.message : String(err)))
            }}
          />

          {busy === 'search' && <SkeletonRows />}

          {ranked.length === 0 && busy !== 'search' && (
            <div className="rounded-2xl border-2 border-dashed border-border p-10 text-center">
              <p className="font-display text-lg font-bold">Nothing on the table yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Pitch an idea above, or let Huddle search {plan.data.city} for you.
              </p>
            </div>
          )}

          {focused && (
            <div className="animate-rise flex items-center justify-between gap-2 rounded-2xl bg-[#dbe8fc] px-4 py-2.5 text-sm">
              <span className="min-w-0 truncate">
                Showing <span className="font-semibold">{focused.record.data.title}</span> from the map
              </span>
              <Button size="sm" variant="ghost" onClick={() => setSelectedIdea(null)}>
                Show all ideas
              </Button>
            </div>
          )}

          <ul className="flex flex-col gap-3" data-testid="idea-list">
            {ranked.map(({ record, votes }, index) => {
              const isTop = record.recordId === topId
              if (focused && record.recordId !== focused.record.recordId) return null
              return (
                <li
                  key={`${record.recordId}-${focused ? 'focused' : 'all'}`}
                  className={`animate-rise group relative overflow-hidden rounded-2xl border bg-card p-4 transition-shadow hover:shadow-md ${
                    isTop ? 'border-primary shadow-md shadow-primary/10' : 'border-border'
                  }`}
                >
                  <div className="flex gap-4">
                    <button
                      type="button"
                      onClick={() => toggleVote(record.recordId, votes.mine)}
                      disabled={!voteMut.ready || locked}
                      aria-pressed={!!votes.mine}
                      aria-label={votes.mine ? 'Remove your vote' : 'Vote for this idea'}
                      className={`flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl border-2 text-sm transition-all active:scale-95 ${
                        votes.mine
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border hover:border-primary hover:text-primary'
                      }`}
                    >
                      <ThumbsUp className="h-4 w-4" />
                      <span className="text-lg font-bold leading-none">{votes.count}</span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-muted-foreground">#{index + 1}</span>
                        <span className="font-semibold">{record.data.title}</span>
                        {isTop && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#ffc447] text-[#1f2140] px-2 py-0.5 text-[10px] font-bold uppercase">
                            <Crown className="h-3 w-3" /> Top pick
                          </span>
                        )}
                        {record.data.cost && (
                          <span className="rounded-full bg-[#f3f3db] px-2 py-0.5 text-[11px] font-semibold text-[#1f2140]">
                            {record.data.cost}
                          </span>
                        )}
                        {record.data.source === 'search' && <Badge variant="secondary">from web</Badge>}
                        {/^https?:\/\//i.test(record.data.url) && (
                          <a
                            href={record.data.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="text-muted-foreground hover:text-primary"
                            aria-label="Open link"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                      {record.data.note && (
                        <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{record.data.note}</p>
                      )}
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-500"
                          style={{ width: `${(votes.count / maxVotes) * 100}%` }}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>by {record.data.authorName}</span>
                        {votes.names.length > 0 && <AvatarStack names={votes.names} ring="border-card" small />}
                      </div>
                    </div>
                    {record.createdBy === userId && (
                      <button
                        type="button"
                        onClick={() => void ideaMut.remove(record.recordId)}
                        className="self-start text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus:opacity-100"
                        aria-label="Delete idea"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <aside className="flex flex-col gap-6 lg:sticky lg:top-6 lg:self-start">
          {ranked.length > 0 && (
            <div className="rounded-2xl border border-border bg-card p-3 shadow-sm">
              {mapPins.length > 0 ? (
                <PlanMap pins={mapPins} selectedId={focused?.record.recordId ?? null} onSelect={selectIdea} />
              ) : (
                <div className="flex h-40 items-center justify-center rounded-xl bg-muted text-sm text-muted-foreground">
                  No places on the map yet
                </div>
              )}
              {unlocated > 0 && (
                <div className="mt-2 flex items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                  <span>{unlocated} idea{unlocated === 1 ? '' : 's'} not on the map</span>
                  <Button size="sm" variant="ghost" disabled={busy !== null || locked} onClick={locate}>
                    {busy === 'locate' ? 'Finding…' : 'Find on map'}
                  </Button>
                </div>
              )}
            </div>
          )}

          <WeatherCard
            weather={weather}
            busy={busy}
            onRefresh={() => run('weather', 'fetchWeather', () => 'Forecast updated')}
          />

          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display flex items-center gap-2 text-xl font-bold">
                <Sparkles className="h-5 w-5 text-primary" /> The plan
              </h2>
              <Button
                size="sm"
                disabled={busy !== null || ranked.length === 0 || locked}
                onClick={() => run('itinerary', 'draftItinerary', () => 'Itinerary drafted')}
              >
                {busy === 'itinerary' ? 'Drafting…' : plan.data.itinerary ? 'Redraft' : 'Draft from votes'}
              </Button>
            </div>
            {busy === 'itinerary' ? (
              <SkeletonRows />
            ) : plan.data.itinerary ? (
              <>
                <Itinerary text={plan.data.itinerary} />
                {typeof plan.data.itineraryCost === 'number' && plan.data.itineraryCost > 0 && (
                  <p
                    className={`mt-4 rounded-xl px-3 py-2 text-sm font-semibold ${
                      budget > 0 && plan.data.itineraryCost > budget
                        ? 'bg-[#fde4f2] text-[#9b1c5a]'
                        : 'bg-[#dbe8fc] text-[#1f2140]'
                    }`}
                    data-testid="itinerary-total"
                  >
                    About ${plan.data.itineraryCost} per person
                    {budget > 0 &&
                      (plan.data.itineraryCost > budget
                        ? ` · $${plan.data.itineraryCost - budget} over your $${budget} budget`
                        : ` · within your $${budget} budget`)}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Vote on ideas and check the forecast, then let AI turn the group's top picks into a
                schedule that works around the weather.
              </p>
            )}

            {!locked && (
              <div className="mt-5 flex items-end gap-3 border-t border-border pt-4">
                <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  From
                  <Input type="time" value={startTime} disabled={!isHost} onChange={(e) => setWindow({ startTime: e.target.value })} />
                </label>
                <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Until
                  <Input type="time" value={endTime} disabled={!isHost} onChange={(e) => setWindow({ endTime: e.target.value })} />
                </label>
                <label className="flex w-24 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  $ / person
                  <Input
                    key={budget}
                    type="number"
                    min={0}
                    defaultValue={budget || ''}
                    placeholder="any"
                    disabled={!isHost}
                    onBlur={(e) => setBudget(e.target.value)}
                  />
                </label>
              </div>
            )}

            {isHost && !locked && plan.data.itinerary && (
              <Button className="mt-4 w-full" onClick={() => setLocked(true)} disabled={!planMut.ready}>
                <Lock className="mr-2 h-4 w-4" /> Lock it in
              </Button>
            )}
            {!isHost && !locked && plan.data.itinerary && (
              <p className="mt-4 text-xs text-muted-foreground">Waiting for {plan.data.hostName} to lock in the plan.</p>
            )}
          </div>

          {locked && (
            <div className="animate-rise rounded-2xl border-2 border-primary bg-card p-5 shadow-sm" data-testid="rsvp-card">
              <h2 className="font-display text-xl font-bold">Are you in?</h2>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {RSVP_OPTIONS.map((o) => {
                  const count = rsvpQ.records.filter((r) => r.data.status === o.value).length
                  const active = myRsvp?.data.status === o.value
                  return (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => setRsvp(o.value)}
                      disabled={!rsvpMut.ready}
                      aria-pressed={active}
                      className={`rounded-xl border-2 px-2 py-2.5 text-sm font-semibold transition-all active:scale-95 ${
                        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:border-primary'
                      }`}
                    >
                      {active && <Check className="mr-1 inline h-3.5 w-3.5" />}
                      {o.label}
                      <span className="block text-xs font-normal opacity-80">{count}</span>
                    </button>
                  )
                })}
              </div>
              {going.length > 0 && (
                <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <AvatarStack names={going.map((r) => r.data.name)} ring="border-card" small />
                  <span>{going.map((r) => r.data.name).join(', ')}</span>
                </div>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <a
                  href={googleCalendarUrl(plan.data, window.location.href)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-border px-3 py-2 text-xs font-semibold hover:border-primary"
                >
                  <CalendarPlus className="h-3.5 w-3.5" /> Google Calendar
                </a>
                <a
                  href={`/api/calendar/${planId}.ics`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-border px-3 py-2 text-xs font-semibold hover:border-primary"
                >
                  <CalendarPlus className="h-3.5 w-3.5" /> Apple / Outlook
                </a>
              </div>
              {isHost && (
                <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
                  <Button
                    disabled={busy !== null}
                    onClick={() => run('email', 'sendPlanEmail', (d) => `Emailed the plan to ${d.sent ?? 0} people`)}
                  >
                    <Mail className="mr-2 h-4 w-4" />
                    {busy === 'email' ? 'Sending…' : `Email the plan to everyone going (${going.length})`}
                  </Button>
                  {plan.data.emailedAt && (
                    <p className="text-center text-xs text-muted-foreground">
                      Last sent {new Date(plan.data.emailedAt).toLocaleString()}
                    </p>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => setLocked(false)} disabled={!planMut.ready}>
                    <Unlock className="mr-2 h-4 w-4" /> Reopen voting
                  </Button>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

function AvatarStack({ names, ring, small }: { names: string[]; ring: string; small?: boolean }) {
  const shown = names.slice(0, 5)
  const size = small ? 'h-6 w-6 text-[10px]' : 'h-8 w-8 text-xs'
  return (
    <span className="flex -space-x-2" title={names.join(', ')}>
      {shown.map((n, i) => (
        <span
          key={`${n}-${i}`}
          className={`flex items-center justify-center rounded-full border-2 font-semibold text-[#1f2140] ${size} ${ring}`}
          style={{ backgroundColor: colorFor(n) }}
        >
          {initials(n)}
        </span>
      ))}
      {names.length > shown.length && (
        <span className={`flex items-center justify-center rounded-full border-2 bg-muted font-semibold text-foreground ${size} ${ring}`}>
          +{names.length - shown.length}
        </span>
      )}
    </span>
  )
}

function AddIdeaForm({ disabled, onAdd }: { disabled: boolean; onAdd: (title: string, note: string) => unknown }) {
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(false)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    onAdd(title.trim(), note.trim())
    setTitle('')
    setNote('')
    setOpen(false)
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 shadow-sm"
      data-testid="add-idea-form"
    >
      <div className="flex gap-2">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={() => setOpen(true)}
          placeholder="Pitch an idea, e.g. Ponce City Market rooftop"
          maxLength={120}
        />
        <Button type="submit" disabled={disabled || !title.trim()}>
          Add
        </Button>
      </div>
      {open && (
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Sell it to the group (optional)"
          rows={2}
          maxLength={280}
        />
      )}
    </form>
  )
}

function WeatherCard({
  weather,
  busy,
  onRefresh,
}: {
  weather: WeatherSummary | null
  busy: Busy
  onRefresh: () => void
}) {
  const look = weatherLook(weather)
  const Icon = look.icon
  return (
    <div className={`overflow-hidden rounded-2xl p-5 shadow-sm ${look.className}`}>
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-bold">Weather</h2>
        <Button size="sm" variant="ghost" className="hover:bg-white/30" disabled={busy !== null} onClick={onRefresh}>
          {busy === 'weather' ? 'Checking…' : weather ? 'Refresh' : 'Check forecast'}
        </Button>
      </div>
      {!weather && <p className="mt-2 text-sm opacity-80">Pull the forecast for the day so the plan can work around it.</p>}
      {weather && !weather.available && <p className="mt-2 text-sm opacity-80">{weather.reason}</p>}
      {weather?.available && (
        <>
          <div className="mt-2 flex items-center gap-4">
            <Icon className="h-14 w-14" strokeWidth={1.5} />
            <div>
              <p className="text-4xl font-bold leading-none">
                {weather.high}°<span className="text-xl font-medium opacity-70"> / {weather.low}°F</span>
              </p>
              <p className="mt-1 capitalize opacity-80">{weather.conditions?.join(', ')}</p>
            </div>
          </div>
          {weather.hourly && weather.hourly.length > 0 && (
            <>
              <ul className="mt-4 flex gap-2 overflow-x-auto pb-1 text-center text-xs">
                {weather.hourly.map((h) => (
                  <li key={h.time} className="min-w-14 rounded-xl bg-white/40 px-2 py-2">
                    <div className="opacity-70">{h.time}</div>
                    <div className="text-sm font-semibold">{h.temp}°</div>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[10px] opacity-60">Times in UTC</p>
            </>
          )}
          {weather.source === 'extended' && (
            <p className="mt-3 text-xs opacity-70">Long-range forecast, so it may shift. Refresh closer to the day.</p>
          )}
          {weather.source === 'typical' && (
            <p className="mt-3 text-xs opacity-70">Too far out to forecast. This is what this date looked like last year.</p>
          )}
        </>
      )}
    </div>
  )
}

function Itinerary({ text }: { text: string }) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const stops = lines.filter((l) => /^\d{1,2}:\d{2}/.test(l))
  const notes = lines.filter((l) => !/^\d{1,2}:\d{2}/.test(l))
  if (stops.length === 0) {
    return <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed" data-testid="itinerary">{text}</pre>
  }
  return (
    <div data-testid="itinerary">
      <ol className="relative ml-2 border-l-2 border-secondary">
        {stops.map((line, i) => {
          const [time, activity, ...why] = line.split(/\s+[-–—]\s+/)
          return (
            <li key={i} className="animate-rise relative mb-5 ml-5 last:mb-0" style={{ animationDelay: `${i * 70}ms` }}>
              <span className="absolute -left-[27px] top-0.5 h-3 w-3 rounded-full border-2 border-card bg-primary" />
              <p className="text-xs font-bold text-primary">{time}</p>
              <p className="font-semibold">{activity ?? line}</p>
              {why.length > 0 && <p className="text-sm text-muted-foreground">{why.join(' - ')}</p>}
            </li>
          )
        })}
      </ol>
      {notes.map((n, i) => (
        <p key={i} className="mt-4 rounded-xl bg-muted p-3 text-sm text-muted-foreground">
          {n}
        </p>
      ))}
    </div>
  )
}

function SkeletonRows() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-16 animate-pulse rounded-2xl bg-muted" />
      ))}
    </div>
  )
}

function weatherLook(weather: WeatherSummary | null): { icon: LucideIcon; className: string } {
  const text = weather?.available ? (weather.conditions ?? []).join(' ') : ''
  if (/snow/.test(text)) return { icon: CloudSnow, className: 'bg-gradient-to-br from-[#f4f8ff] to-[#c9dcfb] text-[#1f2140]' }
  if (/rain|drizzle|thunder/.test(text)) return { icon: CloudRain, className: 'bg-gradient-to-br from-[#dbe8fc] to-[#8ec1ff] text-[#1f2140]' }
  if (/clear/.test(text)) return { icon: Sun, className: 'bg-gradient-to-br from-[#fff3cc] to-[#ffc447] text-[#1f2140]' }
  if (/cloud/.test(text)) return { icon: Cloud, className: 'bg-gradient-to-br from-[#f1f0fb] to-[#b1abf0] text-[#1f2140]' }
  return { icon: CloudSun, className: 'bg-gradient-to-br from-[#fff7dc] to-[#dbe8fc] text-[#1f2140]' }
}

function colorFor(name: string): string {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

function parseWeather(raw: string): WeatherSummary | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as WeatherSummary
  } catch {
    return null
  }
}

function formatDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}
