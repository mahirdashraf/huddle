import type { ActionHandler, ActionResult, ActionTools } from 'deepspace/worker'
import type { Env } from '../../worker'

/**
 * Huddle server actions. Each one reads the plan, calls one integration
 * (weather / web search / AI), and writes the result back into records,
 * so every open browser on the plan sees it through its live useQuery.
 */

interface PlanRow extends Record<string, unknown> {
  title: string
  city: string
  date: string
  vibe: string
  weather: string
  itinerary: string
}

interface IdeaRow extends Record<string, unknown> {
  planId: string
  title: string
  note: string
  url: string
  source: string
}

export interface WeatherSummary {
  available: boolean
  reason?: string
  high?: number
  low?: number
  conditions?: string[]
  hourly?: { time: string; temp: number; description: string }[]
}

interface ForecastEntry {
  dt: number
  temp: number
  description: string
}

interface ExaResult {
  title?: string
  url?: string
  summary?: string
  text?: string
}

interface ModelResponse {
  content?: { type: string; text?: string }[]
}

const ITINERARY_MODEL = 'claude-haiku-4-5'

function fail(error: string): ActionResult<never> {
  console.error('[huddle action]', error)
  return { success: false, error }
}

function planIdFrom(params: Record<string, unknown>): string | null {
  const id = params.planId
  return typeof id === 'string' && id.length > 0 && id.length < 128 ? id : null
}

async function loadPlan(tools: ActionTools, planId: string) {
  const res = await tools.get<PlanRow>('plans', planId)
  if (!res.success) return null
  return res.data.record.data
}

function parseWeather(raw: string): WeatherSummary | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as WeatherSummary
  } catch {
    return null
  }
}

/** Forecast for the plan's city, narrowed to the plan's date. */
const fetchWeather: ActionHandler<Env> = async ({ params, tools }) => {
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const plan = await loadPlan(tools, planId)
  if (!plan) return fail('Plan not found')

  const res = await tools.integration<ForecastEntry[]>('openweathermap/forecast', {
    q: plan.city,
    units: 'imperial',
  })
  if (!res.success) return fail(`Weather lookup failed: ${res.error}`)

  const entries = Array.isArray(res.data) ? res.data : []
  // OpenWeather timestamps are UTC; matching on the UTC date is close enough
  // for a day-level plan and keeps the action free of timezone lookups.
  const sameDay = entries.filter(
    (e) => new Date(e.dt * 1000).toISOString().slice(0, 10) === plan.date,
  )

  let summary: WeatherSummary
  if (sameDay.length === 0) {
    summary = {
      available: false,
      reason: entries.length
        ? 'The forecast only covers the next 5 days. Check back closer to the date.'
        : `No forecast found for "${plan.city}".`,
    }
  } else {
    const temps = sameDay.map((e) => e.temp)
    summary = {
      available: true,
      high: Math.round(Math.max(...temps)),
      low: Math.round(Math.min(...temps)),
      conditions: [...new Set(sameDay.map((e) => e.description))],
      hourly: sameDay.map((e) => ({
        time: new Date(e.dt * 1000).toISOString().slice(11, 16),
        temp: Math.round(e.temp),
        description: e.description,
      })),
    }
  }

  const upd = await tools.update<PlanRow>('plans', planId, { weather: JSON.stringify(summary) })
  if (!upd.success) return fail(upd.error)
  return { success: true, data: summary }
}

/** Find real places for the plan's city + vibe and add them as ideas. */
const suggestPlaces: ActionHandler<Env> = async ({ params, tools }) => {
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const plan = await loadPlan(tools, planId)
  if (!plan) return fail('Plan not found')

  const query = `best places for ${plan.vibe || 'a fun day out'} in ${plan.city}`
  const res = await tools.integration<{ results?: ExaResult[] }>('exa/search', {
    query,
    numResults: 6,
    type: 'auto',
    contents: { summary: { query: `What is this place and why go there? One sentence.` } },
  })
  if (!res.success) return fail(`Search failed: ${res.error}`)

  const existing = await tools.query<IdeaRow>('ideas', { where: { planId } })
  if (!existing.success) return fail(existing.error)
  const seen = new Set(existing.data.records.map((r) => r.data.url).filter(Boolean))

  let added = 0
  for (const r of res.data.results ?? []) {
    if (!r.url || !r.title || seen.has(r.url)) continue
    seen.add(r.url)
    const note = (r.summary ?? r.text ?? '').trim().slice(0, 280)
    const created = await tools.create<IdeaRow>('ideas', {
      planId,
      title: r.title.slice(0, 120),
      note,
      url: r.url,
      source: 'search',
      authorName: 'Web search',
    })
    if (!created.success) return fail(created.error)
    added++
  }
  return { success: true, data: { added } }
}

/** Ask the model for an itinerary from the voted ideas and the weather. */
const draftItinerary: ActionHandler<Env> = async ({ params, tools }) => {
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const plan = await loadPlan(tools, planId)
  if (!plan) return fail('Plan not found')

  const ideas = await tools.query<IdeaRow>('ideas', { where: { planId } })
  if (!ideas.success) return fail(ideas.error)
  const votes = await tools.query<{ ideaId: string }>('votes', { where: { planId } })
  if (!votes.success) return fail(votes.error)

  const counts = new Map<string, number>()
  for (const v of votes.data.records) counts.set(v.data.ideaId, (counts.get(v.data.ideaId) ?? 0) + 1)

  const ranked = ideas.data.records
    .map((r) => ({ ...r.data, votes: counts.get(r.recordId) ?? 0 }))
    .sort((a, b) => b.votes - a.votes)
  if (ranked.length === 0) return fail('Add a few ideas before drafting an itinerary.')

  const weather = parseWeather(plan.weather)
  const weatherLine = weather?.available
    ? `High ${weather.high}°F, low ${weather.low}°F, ${weather.conditions?.join(', ')}. Hourly (UTC): ${weather.hourly
        ?.map((h) => `${h.time} ${h.temp}°F ${h.description}`)
        .join('; ')}`
    : 'Unknown (no forecast yet).'

  const ideaLines = ranked
    .map((i) => `- ${i.title} [${i.votes} vote${i.votes === 1 ? '' : 's'}]${i.note ? `: ${i.note}` : ''}`)
    .join('\n')

  const res = await tools.integration<ModelResponse>('anthropic/chat-completion', {
    model: ITINERARY_MODEL,
    max_tokens: 900,
    system:
      'You plan group outings. Write a short, practical itinerary for one day. ' +
      'Favor the ideas with the most votes, skip low-vote ideas if the day gets crowded, ' +
      'and move outdoor items indoors or to drier hours when the weather calls for it. ' +
      'Format: 4-6 lines, each "HH:MM - Activity - one short reason". Then one line starting "Weather note:". ' +
      'Plain text only, no markdown, no preamble.',
    messages: [
      {
        role: 'user',
        content: `Plan: ${plan.title}\nCity: ${plan.city}\nDate: ${plan.date}\nVibe: ${plan.vibe || 'any'}\nWeather: ${weatherLine}\n\nIdeas (with group votes):\n${ideaLines}`,
      },
    ],
  })
  if (!res.success) return fail(`Itinerary draft failed: ${res.error}`)

  const text = (res.data.content ?? [])
    .map((c) => c.text ?? '')
    .join('')
    .trim()
  if (!text) return fail('The model returned an empty itinerary.')

  const upd = await tools.update<PlanRow>('plans', planId, { itinerary: text })
  if (!upd.success) return fail(upd.error)
  return { success: true, data: { itinerary: text } }
}

export const actions: Record<string, ActionHandler<Env>> = {
  fetchWeather,
  suggestPlaces,
  draftItinerary,
}
