/**
 * A single plan, shared by link. Ideas and votes are live records, so every
 * friend on this page sees new ideas and vote counts as they happen. The
 * three buttons call server actions that write weather, web-found places and
 * the AI itinerary back into records — those updates arrive the same way.
 */

import { useMemo, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { useAuthProfileReady, useDisplayName, useMutations, useQuery } from 'deepspace'
import { SignInOverlay, SIGN_IN_HINT } from '@/components/SignInOverlay'
import { CloudSun, ExternalLink, Link2, Search, Sparkles, ThumbsUp, Trash2 } from 'lucide-react'
import { Badge, Button, Input, Textarea, useToast } from '@/components/ui'
import { callAction } from '@/lib/callAction'
import type { WeatherSummary } from '../../../actions'

interface Plan {
  title: string
  city: string
  date: string
  vibe: string
  hostName: string
  weather: string
  itinerary: string
}

interface Idea {
  planId: string
  title: string
  note: string
  url: string
  source: string
  authorName: string
}

interface Vote {
  planId: string
  ideaId: string
  voterName: string
}

type Busy = null | 'weather' | 'search' | 'itinerary'

export default function PlanPage() {
  const { id } = useParams<{ id: string }>()
  const { isSignedIn, user, isLoaded } = useAuthProfileReady({ requireUser: true })
  const [showAuth, setShowAuth] = useState(false)

  if (!isLoaded) return null
  if (!isSignedIn || !user) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-24 text-center">
        <h1 className="text-2xl font-semibold">You've been invited to a plan</h1>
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

  // useQuery filters on data columns only, not the record id, so the plan is
  // picked out of the plans list client-side.
  const plansQ = useQuery<Plan>('plans', {})
  const ideasQ = useQuery<Idea>('ideas', { where: { planId }, orderBy: 'createdAt', orderDir: 'asc' })
  const votesQ = useQuery<Vote>('votes', { where: { planId } })
  const ideaMut = useMutations<Idea>('ideas')
  const voteMut = useMutations<Vote>('votes')

  const plan = plansQ.records.find((r) => r.recordId === planId)

  const ranked = useMemo(() => {
    const byIdea = new Map<string, { count: number; names: string[]; mine: string | null }>()
    for (const v of votesQ.records) {
      const entry = byIdea.get(v.data.ideaId) ?? { count: 0, names: [], mine: null }
      entry.count++
      entry.names.push(v.data.voterName)
      if (v.createdBy === userId) entry.mine = v.recordId
      byIdea.set(v.data.ideaId, entry)
    }
    return ideasQ.records
      .map((r) => ({ record: r, votes: byIdea.get(r.recordId) ?? { count: 0, names: [], mine: null } }))
      .sort((a, b) => b.votes.count - a.votes.count)
  }, [ideasQ.records, votesQ.records, userId])

  async function run(kind: Exclude<Busy, null>, name: string, okMessage: (d: Record<string, unknown>) => string) {
    setBusy(kind)
    const res = await callAction<Record<string, unknown>>(name, { planId }, { timeoutMs: 60_000 })
    setBusy(null)
    if (res.success) toast.success(okMessage(res.data))
    else toast.error('Something went wrong', res.error)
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

  if (plansQ.status === 'loading') {
    return <p className="p-10 text-center text-muted-foreground">Loading plan…</p>
  }
  if (!plan) {
    return <p className="p-10 text-center text-muted-foreground">This plan doesn't exist or was deleted.</p>
  }

  const weather = parseWeather(plan.data.weather)

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold" data-testid="plan-title">{plan.data.title}</h1>
          <p className="mt-1 text-muted-foreground">
            {plan.data.city} · {formatDate(plan.data.date)}
            {plan.data.vibe ? ` · ${plan.data.vibe}` : ''} · hosted by {plan.data.hostName}
          </p>
        </div>
        <Button variant="outline" onClick={copyInvite}>
          <Link2 className="mr-2 h-4 w-4" /> Copy invite link
        </Button>
      </header>

      <div className="grid gap-8 md:grid-cols-[1.4fr_1fr]">
        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Ideas ({ranked.length})</h2>
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={() => run('search', 'suggestPlaces', (d) => `Added ${d.added ?? 0} places from the web`)}
            >
              <Search className="mr-2 h-4 w-4" />
              {busy === 'search' ? 'Searching…' : `Find places in ${plan.data.city}`}
            </Button>
          </div>

          <AddIdeaForm
            disabled={!ideaMut.ready}
            onAdd={(title, note) =>
              ideaMut.create({ planId, title, note, url: '', source: 'member', authorName: displayName })
            }
          />

          {ranked.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No ideas yet. Pitch one above, or let web search find some.
            </p>
          )}

          <ul className="flex flex-col gap-3" data-testid="idea-list">
            {ranked.map(({ record, votes }) => (
              <li key={record.recordId} className="flex gap-3 rounded-lg border border-border bg-card p-4">
                <button
                  type="button"
                  onClick={() => toggleVote(record.recordId, votes.mine)}
                  disabled={!voteMut.ready}
                  aria-pressed={!!votes.mine}
                  aria-label={votes.mine ? 'Remove your vote' : 'Vote for this idea'}
                  className={`flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-md border text-sm transition-colors ${
                    votes.mine
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border hover:bg-accent'
                  }`}
                >
                  <ThumbsUp className="h-4 w-4" />
                  <span className="font-semibold">{votes.count}</span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{record.data.title}</span>
                    {record.data.source === 'search' && <Badge variant="secondary">from web</Badge>}
                    {record.data.url && (
                      <a href={record.data.url} target="_blank" rel="noreferrer noopener" className="text-muted-foreground hover:text-foreground" aria-label="Open link">
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                  {record.data.note && <p className="mt-1 text-sm text-muted-foreground">{record.data.note}</p>}
                  <p className="mt-2 text-xs text-muted-foreground">
                    by {record.data.authorName}
                    {votes.names.length > 0 && ` · voted: ${votes.names.join(', ')}`}
                  </p>
                </div>
                {record.createdBy === userId && (
                  <button
                    type="button"
                    onClick={() => void ideaMut.remove(record.recordId)}
                    className="self-start text-muted-foreground hover:text-destructive"
                    aria-label="Delete idea"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <aside className="flex flex-col gap-6">
          <div className="rounded-lg border border-border bg-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-semibold">
                <CloudSun className="h-4 w-4" /> Weather
              </h2>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => run('weather', 'fetchWeather', () => 'Forecast updated')}
              >
                {busy === 'weather' ? 'Checking…' : weather ? 'Refresh' : 'Check forecast'}
              </Button>
            </div>
            <WeatherBlock weather={weather} />
          </div>

          <div className="rounded-lg border border-border bg-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-semibold">
                <Sparkles className="h-4 w-4" /> Itinerary
              </h2>
              <Button
                size="sm"
                disabled={busy !== null || ranked.length === 0}
                onClick={() => run('itinerary', 'draftItinerary', () => 'Itinerary drafted')}
              >
                {busy === 'itinerary' ? 'Drafting…' : plan.data.itinerary ? 'Redraft' : 'Draft from votes'}
              </Button>
            </div>
            {plan.data.itinerary ? (
              <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed" data-testid="itinerary">
                {plan.data.itinerary}
              </pre>
            ) : (
              <p className="text-sm text-muted-foreground">
                Vote on ideas, check the forecast, then let AI turn the top picks into a schedule.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}

function AddIdeaForm({ disabled, onAdd }: { disabled: boolean; onAdd: (title: string, note: string) => unknown }) {
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    onAdd(title.trim(), note.trim())
    setTitle('')
    setNote('')
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-lg border border-border p-3" data-testid="add-idea-form">
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Pitch an idea, e.g. Ponce City Market rooftop" maxLength={120} />
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why? (optional)" rows={2} maxLength={280} />
      <Button type="submit" size="sm" className="self-end" disabled={disabled || !title.trim()}>
        Add idea
      </Button>
    </form>
  )
}

function WeatherBlock({ weather }: { weather: WeatherSummary | null }) {
  if (!weather) return <p className="text-sm text-muted-foreground">No forecast yet.</p>
  if (!weather.available) return <p className="text-sm text-muted-foreground">{weather.reason}</p>
  return (
    <div className="text-sm">
      <p className="text-2xl font-semibold">
        {weather.high}° <span className="text-base font-normal text-muted-foreground">/ {weather.low}°F</span>
      </p>
      <p className="mb-3 capitalize text-muted-foreground">{weather.conditions?.join(', ')}</p>
      <ul className="grid grid-cols-4 gap-2 text-center text-xs">
        {weather.hourly?.map((h) => (
          <li key={h.time} className="rounded bg-muted p-1.5">
            <div className="text-muted-foreground">{h.time} UTC</div>
            <div className="font-medium">{h.temp}°</div>
          </li>
        ))}
      </ul>
    </div>
  )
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
