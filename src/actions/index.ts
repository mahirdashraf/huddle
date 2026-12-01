import { isAnonymousUserId } from 'deepspace/worker'
import type { ActionHandler, ActionResult, ActionTools } from 'deepspace/worker'
import type { Env } from '../../worker'
import { googleCalendarUrl, parseStops } from '../lib/calendar'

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
  hostName: string
  planKey?: string
  members?: string
  budget?: number
  itineraryCost?: number
  startTime?: string
  endTime?: string
  status?: string
  emailedAt?: string
}

interface IdeaRow extends Record<string, unknown> {
  planId: string
  title: string
  note: string
  url: string
  source: string
  cost?: string
  costUsd?: number
  costSource?: string
  lat?: number
  lon?: number
}

export interface WeatherSummary {
  available: boolean
  reason?: string
  /** forecast: OpenWeatherMap 5-day; extended: Open-Meteo 16-day; typical: same date last year */
  source?: 'forecast' | 'extended' | 'typical'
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

/**
 * Weather for the plan's date, from the best source that reaches it:
 *  - within 5 days: OpenWeatherMap (DeepSpace integration), 3-hour steps;
 *  - 6-16 days out: Open-Meteo daily forecast (free, keyless public API);
 *  - further out: the same date last year from Open-Meteo's archive, labeled
 *    as an estimate rather than a forecast.
 */
const fetchWeather: ActionHandler<Env> = async ({ params, tools, userId }) => {
  if (isAnonymousUserId(userId)) return fail('Sign in required')
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const plan = await loadPlan(tools, planId)
  if (!plan) return fail('Plan not found')
  // Actions bypass RBAC, so the lock is enforced here, not just in the UI.
  if (plan.status === 'locked') return fail('This plan is locked in. Reopen voting to change it.')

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
  if (sameDay.length > 0) {
    const temps = sameDay.map((e) => e.temp)
    summary = {
      available: true,
      source: 'forecast',
      high: Math.round(Math.max(...temps)),
      low: Math.round(Math.min(...temps)),
      conditions: [...new Set(sameDay.map((e) => e.description))],
      hourly: sameDay.map((e) => ({
        time: new Date(e.dt * 1000).toISOString().slice(11, 16),
        temp: Math.round(e.temp),
        description: e.description,
      })),
    }
  } else {
    try {
      const coords = await geocode(tools, plan.city)
      summary = coords
        ? await openMeteoDay(coords, plan.date)
        : { available: false, reason: `Couldn't find "${plan.city}" on the map.` }
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err))
    }
  }

  const upd = await tools.update<PlanRow>('plans', planId, { weather: JSON.stringify(summary) })
  if (!upd.success) return fail(upd.error)
  return { success: true, data: summary }
}

interface Coords {
  lat: number
  lon: number
}

async function geocode(tools: ActionTools, city: string): Promise<Coords | null> {
  const res = await tools.integration<unknown>('openweathermap/geocoding', { q: city, limit: 1 })
  if (!res.success) throw new Error(`Geocoding failed: ${res.error}`)
  const data = res.data as { results?: unknown[] } | unknown[]
  const list = Array.isArray(data) ? data : (data.results ?? [])
  const first = list[0] as { lat?: unknown; lon?: unknown } | undefined
  if (!first || typeof first.lat !== 'number' || typeof first.lon !== 'number') return null
  return { lat: first.lat, lon: first.lon }
}

interface OpenMeteoDaily {
  daily?: {
    time: string[]
    temperature_2m_max: number[]
    temperature_2m_min: number[]
    weather_code: number[]
  }
}

const DAILY = 'daily=temperature_2m_max,temperature_2m_min,weather_code&temperature_unit=fahrenheit&timezone=auto'

async function openMeteoDay({ lat, lon }: Coords, date: string): Promise<WeatherSummary> {
  const target = new Date(`${date}T00:00:00Z`)
  const daysOut = Math.round((target.getTime() - Date.now()) / 86_400_000)
  if (Number.isNaN(daysOut)) return { available: false, reason: 'The plan date is not valid.' }

  if (daysOut <= 15) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&${DAILY}&start_date=${date}&end_date=${date}`
    const day = await fetchDaily(url)
    if (day) return { available: true, source: 'extended', ...day }
  }

  const lastYear = `${target.getUTCFullYear() - 1}${date.slice(4)}`
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&${DAILY}&start_date=${lastYear}&end_date=${lastYear}`
  const day = await fetchDaily(url)
  if (!day) return { available: false, reason: 'No weather data found for that date.' }
  return { available: true, source: 'typical', ...day }
}

async function fetchDaily(url: string): Promise<Pick<WeatherSummary, 'high' | 'low' | 'conditions'> | null> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const body = (await res.json()) as OpenMeteoDaily
  const d = body.daily
  if (!d || d.time.length === 0 || d.temperature_2m_max[0] == null) return null
  return {
    high: Math.round(d.temperature_2m_max[0]),
    low: Math.round(d.temperature_2m_min[0]),
    conditions: [describeCode(d.weather_code[0])],
  }
}

/** WMO weather codes (used by Open-Meteo) to the same wording style as OpenWeather. */
function describeCode(code: number): string {
  if (code === 0) return 'clear sky'
  if (code <= 2) return 'partly cloudy'
  if (code === 3) return 'overcast clouds'
  if (code <= 48) return 'fog'
  if (code <= 57) return 'drizzle'
  if (code <= 67) return 'rain'
  if (code <= 77) return 'snow'
  if (code <= 82) return 'rain showers'
  if (code <= 86) return 'snow showers'
  return 'thunderstorm'
}

/** Find real places for the plan's city + vibe and add them as ideas. */
const suggestPlaces: ActionHandler<Env> = async ({ params, tools, userId, env }) => {
  if (isAnonymousUserId(userId)) return fail('Sign in required')
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const plan = await loadPlan(tools, planId)
  if (!plan) return fail('Plan not found')
  // Actions bypass RBAC, so the lock is enforced here, not just in the UI.
  if (plan.status === 'locked') return fail('This plan is locked in. Reopen voting to change it.')

  // Search returns pages ("50 things to do in X"), not venues, so the model
  // reads the page text and pulls out specific places, each tied to the page
  // it came from.
  const budgetNote = plan.budget ? ` on a budget under $${plan.budget} per person` : ''
  const query = `best places for ${plan.vibe || 'a fun day out'} in ${plan.city}${budgetNote}`
  const res = await tools.integration<{ results?: ExaResult[] }>('exa/search', {
    query,
    numResults: 5,
    type: 'auto',
    contents: { text: { maxCharacters: 4000 } },
  })
  if (!res.success) return fail(`Search failed: ${res.error}`)
  const pages = (res.data.results ?? []).filter((r) => r.url && r.text)
  if (pages.length === 0) return fail(`No search results for ${plan.city}.`)

  const existing = await tools.query<IdeaRow>('ideas', { where: { planId } })
  if (!existing.success) return fail(existing.error)
  const taken = existing.data.records.map((r) => r.data.title)

  const sources = pages
    .map((p, i) => `[${i}] ${p.title ?? ''} (${p.url})\n${(p.text ?? '').slice(0, 4000)}`)
    .join('\n\n')
  const llm = await tools.integration<ModelResponse>('anthropic/chat-completion', {
    model: ITINERARY_MODEL,
    max_tokens: 900,
    system:
      'You extract specific, real, currently operating venues or spots (a named park, museum, restaurant, market, trail) ' +
      'from web pages. Never return generic categories or article titles. Answer with JSON only.',
    messages: [
      {
        role: 'user',
        content:
          `City: ${plan.city}\nVibe: ${plan.vibe || 'any'}\nBudget: ${plan.budget ? `$${plan.budget} per person for the whole day; prefer places that fit` : 'no limit'}\nAlready on the list (skip these): ${taken.join('; ') || 'none'}\n\n` +
          `Pick up to 6 places from the pages below that fit the vibe. Return a JSON array of ` +
          `{"name": string, "why": string (one short sentence), "cost": string (rough per-person cost like "Free", "~$15", "~$40"), "source": number (page index)}.\n\n${sources}`,
      },
    ],
  })
  if (!llm.success) return fail(`Place extraction failed: ${llm.error}`)

  let places: ExtractedPlace[]
  try {
    places = parsePlaces((llm.data.content ?? []).map((c) => c.text ?? '').join(''))
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err))
  }
  const seen = new Set(taken.map((t) => t.toLowerCase()))
  let added = 0
  for (const place of places) {
    const key = place.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const created = await tools.create<IdeaRow>('ideas', {
      planId,
      title: place.name.slice(0, 120),
      note: place.why.slice(0, 280),
      url: pages[place.source]?.url ?? '',
      source: 'search',
      authorName: 'Web search',
      members: plan.members ?? '[]',
      cost: place.cost.slice(0, 20),
    })
    if (!created.success) return fail(created.error)
    added++
  }
  try {
    await priceMissing(tools, planId, plan.city)
    await locateMissing(tools, env, planId, plan.city)
  } catch (err) {
    // Places were still added; prices/pins fill in on the next enrich.
    console.error('[suggestPlaces] enrich failed', err instanceof Error ? err.message : String(err))
  }
  return { success: true, data: { added } }
}

interface ExtractedPlace {
  name: string
  why: string
  cost: string
  source: number
}

function parsePlaces(text: string): ExtractedPlace[] {
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start === -1 || end <= start) throw new Error('Place extraction returned no JSON list.')
  const raw: unknown = JSON.parse(text.slice(start, end + 1))
  if (!Array.isArray(raw)) throw new Error('Place extraction did not return a list.')
  return raw
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
    .filter((p) => typeof p.name === 'string' && p.name.trim().length > 0)
    .map((p) => ({
      name: String(p.name).trim(),
      why: typeof p.why === 'string' ? p.why.trim() : '',
      cost: typeof p.cost === 'string' ? p.cost.trim() : '',
      source: typeof p.source === 'number' ? p.source : -1,
    }))
}

/** Ask the model for an itinerary from the voted ideas and the weather. */
const draftItinerary: ActionHandler<Env> = async ({ params, tools, userId }) => {
  if (isAnonymousUserId(userId)) return fail('Sign in required')
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const plan = await loadPlan(tools, planId)
  if (!plan) return fail('Plan not found')
  // Actions bypass RBAC, so the lock is enforced here, not just in the UI.
  if (plan.status === 'locked') return fail('This plan is locked in. Reopen voting to change it.')

  try {
    await priceMissing(tools, planId, plan.city)
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err))
  }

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
    ? `${weather.source === 'typical' ? '(No forecast yet; typical for this date based on last year) ' : ''}High ${weather.high}°F, low ${weather.low}°F, ${weather.conditions?.join(', ')}. ${weather.hourly ? ` Hourly (UTC): ${weather.hourly.map((h) => `${h.time} ${h.temp}°F ${h.description}`).join('; ')}` : ''}`
    : 'Unknown (no forecast yet).'

  const ideaLines = ranked
    .map(
      (i) =>
        `- ${i.title} [${i.votes} vote${i.votes === 1 ? '' : 's'}]` +
        `${typeof i.costUsd === 'number' ? ` (cost ${i.cost || `$${i.costUsd}`}, use $${i.costUsd} for budget math${i.costSource ? ', looked up' : ', estimate'})` : ' (cost unknown, estimate conservatively)'}` +
        `${typeof i.lat === 'number' && typeof i.lon === 'number' ? ` @${i.lat.toFixed(4)},${i.lon.toFixed(4)}` : ''}` +
        `${i.note ? `: ${i.note}` : ''}`,
    )
    .join('\n')

  const system =
      'You plan group outings. Write a short, practical itinerary for one day. ' +
      'Favor the ideas with the most votes, skip low-vote ideas if the day gets crowded, ' +
      'and move outdoor items indoors or to drier hours when the weather calls for it. ' +
      'Every stop must start and end inside the given time window; size the number of stops to fit it. ' +
      'When ideas have coordinates (@lat,lon), order stops to keep nearby places together and avoid crossing town. ' +
      'End every stop line with its per-person cost in parentheses as a whole number, e.g. ($55) or ($0). ' +
      'Use the cost given for each idea; never lower it. Meals and unpriced stops need a realistic estimate. ' +
      'If a per-person budget is given, the costs on all lines must add up to no more than it: drop or swap pricey stops (free parks, cheaper food) rather than shrink prices. ' +
      'Format: 3-6 lines, each "HH:MM - Activity - one short reason" in 24-hour local time. Then one line starting "Weather note:". ' +
      'Plain text only, no markdown, no preamble.'
  const prompt = `Plan: ${plan.title}\nCity: ${plan.city}\nDate: ${plan.date}\nVibe: ${plan.vibe || 'any'}\nTime window: ${plan.startTime || '10:00'} to ${plan.endTime || '21:00'}\nBudget: ${plan.budget ? `$${plan.budget} per person` : 'no limit'}\nWeather: ${weatherLine}\n\nIdeas (with group votes):\n${ideaLines}`

  const messages: { role: 'user' | 'assistant'; content: string }[] = [{ role: 'user', content: prompt }]
  let text = ''
  let total = 0
  const budget = plan.budget ?? 0
  // The model is asked to stay under budget, but the total is checked here:
  // one retry with the real number, then the result is stored either way and
  // the UI flags it if it is still over.
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await tools.integration<ModelResponse>('anthropic/chat-completion', {
      model: ITINERARY_MODEL,
      max_tokens: 900,
      system,
      messages,
    })
    if (!res.success) return fail(`Itinerary draft failed: ${res.error}`)
    text = (res.data.content ?? []).map((c) => c.text ?? '').join('').trim()
    if (!text) return fail('The model returned an empty itinerary.')
    total = itineraryTotal(text)
    if (!budget || total <= budget) break
    messages.push(
      { role: 'assistant', content: text },
      {
        role: 'user',
        content: `Those stops add up to $${total} per person, over the $${budget} budget. Rewrite the day so the costs total $${budget} or less. Keep the real prices; drop or swap stops instead.`,
      },
    )
  }

  const upd = await tools.update<PlanRow>('plans', planId, { itinerary: text, itineraryCost: total })
  if (!upd.success) return fail(upd.error)
  return { success: true, data: { itinerary: text, total, overBudget: budget > 0 && total > budget } }
}

const MAX_RECIPIENTS = 25

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}

/** Host-only: email the locked plan to everyone who RSVP'd "going". */
const sendPlanEmail: ActionHandler<Env> = async ({ params, tools, userId, env }) => {
  if (isAnonymousUserId(userId)) return fail('Sign in required')
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const got = await tools.get<PlanRow>('plans', planId)
  if (!got.success) return fail('Plan not found')
  const { data: plan, createdBy } = got.data.record
  // Actions run with RBAC off, so ownership is checked here explicitly.
  if (createdBy !== userId) return fail('Only the host can email the plan.')
  if (plan.status !== 'locked' || !plan.itinerary) return fail('Lock in a drafted plan before emailing it.')

  const rsvps = await tools.query<{ status: string }>('rsvps', { where: { planId, status: 'going' } })
  if (!rsvps.success) return fail(rsvps.error)
  const userIds = [...new Set([userId, ...rsvps.data.records.map((r) => r.createdBy)])].slice(0, MAX_RECIPIENTS)

  const emails: string[] = []
  for (const id of userIds) {
    const u = await tools.get<{ email?: string }>('users', id)
    if (u.success && u.data.record.data.email) emails.push(u.data.record.data.email)
  }
  if (emails.length === 0) return fail('No email addresses found for the people going.')

  const weather = parseWeather(plan.weather)
  const weatherText = weather?.available
    ? `${weather.high}° / ${weather.low}°F, ${weather.conditions?.join(', ')}${weather.source === 'typical' ? ' (estimate from last year)' : ''}`
    : 'No forecast yet'
  const timeWindow = `${plan.startTime || '10:00'} to ${plan.endTime || '21:00'}`
  const subject = `Huddle: ${plan.title} is locked in (${plan.date})`.replace(/[\r\n]+/g, ' ')
  const origin = `https://${env.APP_NAME}.app.space`
  const planUrl = `${origin}/plan/${planId}`
  const googleUrl = googleCalendarUrl(plan, planUrl)
  const icsUrl = `${origin}/api/calendar/${planId}.ics`
  const prettyDate = new Date(`${plan.date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
  const { stops, notes } = parseStops(plan.itinerary)

  const text =
    `${plan.title}\n${plan.city} · ${prettyDate} · ${timeWindow}\nWeather: ${weatherText}\n\n${plan.itinerary}\n\n` +
    `Open in Huddle: ${planUrl}\nAdd to Google Calendar: ${googleUrl}\nAdd to Apple Calendar / Outlook: ${icsUrl}\n\nSent from Huddle by ${plan.hostName}.`

  const button = (href: string, label: string, bg: string, fg: string) =>
    `<a href="${escapeHtml(href)}" style="display:inline-block;margin:4px 6px 4px 0;padding:11px 18px;border-radius:999px;border:2px solid ${bg === '#ffffff' ? '#e7e5cf' : bg};background:${bg};color:${fg};font-weight:bold;font-size:14px;text-decoration:none">${label}</a>`

  const stopRows = stops.length
    ? stops
        .map(
          (st) =>
            `<tr><td valign="top" style="padding:10px 14px 10px 0;width:60px;font-weight:bold;color:#3d81e9;font-size:15px">${escapeHtml(st.time)}</td>` +
            `<td style="padding:10px 0;border-bottom:1px solid #ecebfc"><div style="font-weight:bold;font-size:15px;color:#1f2140">${escapeHtml(st.activity)}</div>` +
            (st.why ? `<div style="font-size:13px;color:#5b5d78;margin-top:2px">${escapeHtml(st.why)}</div>` : '') +
            `</td></tr>`,
        )
        .join('')
    : `<tr><td style="white-space:pre-wrap;font-size:15px;color:#1f2140">${escapeHtml(plan.itinerary)}</td></tr>`

  const html =
    `<!doctype html><html><head><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>` +
    `<body style="margin:0;padding:24px 12px;background:#fbfaf0;font-family:Helvetica,Arial,sans-serif">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto"><tr><td>` +
    `<div style="font-size:20px;font-weight:bold;color:#3d81e9;margin-bottom:12px">Huddle</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#3d81e9" style="background:#3d81e9;border-radius:20px"><tr><td style="padding:24px">` +
    `<div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#ffffff;opacity:.85">You're in · ${escapeHtml(plan.city)}</div>` +
    `<div style="font-size:28px;font-weight:bold;color:#ffffff;margin-top:6px">${escapeHtml(plan.title)}</div>` +
    `<div style="font-size:15px;color:#ffffff;margin-top:10px">${escapeHtml(prettyDate)} · ${escapeHtml(timeWindow)}</div>` +
    `<div style="display:inline-block;margin-top:12px;padding:6px 12px;border-radius:999px;background:#ffc447;color:#1f2140;font-size:13px;font-weight:bold">${escapeHtml(weatherText)}</div>` +
    `</td></tr></table>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="background:#ffffff;border-radius:20px;margin-top:14px"><tr><td style="padding:20px 24px">` +
    `<div style="font-size:18px;font-weight:bold;color:#1f2140;margin-bottom:6px">The plan</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${stopRows}</table>` +
    notes.map((n) => `<div style="margin-top:14px;padding:12px 14px;border-radius:12px;background:#f3f3db;color:#1f2140;font-size:13px">${escapeHtml(n)}</div>`).join('') +
    `</td></tr></table>` +
    `<div style="margin-top:18px">` +
    button(planUrl, 'Open in Huddle', '#3d81e9', '#ffffff') +
    button(googleUrl, 'Add to Google Calendar', '#ffffff', '#1f2140') +
    button(icsUrl, 'Add to Apple Calendar', '#ffffff', '#1f2140') +
    `</div>` +
    `<div style="font-size:12px;color:#5b5d78;margin-top:18px">Sent from Huddle by ${escapeHtml(plan.hostName)} because you said you're in. The Apple Calendar link also works for Outlook.</div>` +
    `</td></tr></table></body></html>`

  // One message per person so nobody sees anyone else's address.
  for (const to of emails) {
    const sent = await tools.integration('email/send', { to, subject, text, html })
    if (!sent.success) return fail(`Email failed: ${sent.error}`)
  }
  const upd = await tools.update<PlanRow>('plans', planId, { emailedAt: new Date().toISOString() })
  if (!upd.success) return fail(upd.error)
  return { success: true, data: { sent: emails.length } }
}

const MAX_LOCATE = 12

/**
 * Geocode ideas that have no coordinates yet, using OpenStreetMap's Nominatim
 * (free; its policy asks for an identifying User-Agent and at most one request
 * per second, so lookups run sequentially with a pause).
 */
async function locateMissing(tools: ActionTools, env: Env, planId: string, city: string): Promise<number> {
  const ideas = await tools.query<IdeaRow>('ideas', { where: { planId } })
  if (!ideas.success) throw new Error(ideas.error)
  const todo = ideas.data.records.filter((r) => typeof r.data.lat !== 'number').slice(0, MAX_LOCATE)
  let located = 0
  for (const [i, idea] of todo.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1100))
    const q = new URLSearchParams({ q: `${idea.data.title}, ${city}`, format: 'json', limit: '1' })
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${q.toString()}`, {
      headers: { 'User-Agent': `Huddle/1.0 (+https://${env.APP_NAME}.app.space)` },
    })
    if (!res.ok) throw new Error(`Map lookup failed: ${res.status}`)
    const hits = (await res.json()) as { lat?: string; lon?: string }[]
    const lat = Number(hits[0]?.lat)
    const lon = Number(hits[0]?.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
    const upd = await tools.update<IdeaRow>('ideas', idea.recordId, { lat, lon })
    if (!upd.success) throw new Error(upd.error)
    located++
  }
  return located
}

/** Sum of the "($N)" costs on the itinerary's stop lines. */
function itineraryTotal(text: string): number {
  let total = 0
  for (const line of text.split('\n')) {
    if (!/^\s*\d{1,2}:\d{2}/.test(line)) continue
    const m = line.match(/\(~?\$(\d+(?:\.\d+)?)[^)]*\)\s*$/)
    if (m) total += Number(m[1])
  }
  return Math.round(total)
}

const MAX_PRICE = 8

/** Turn a cited answer like "$44.99 to $54.99" into a display range and a
 *  conservative (upper) number. "free" with no dollar figure means $0. */
function parsePrice(answer: string): { cost: string; costUsd: number } | null {
  const amounts = [...answer.matchAll(/\$\s?(\d{1,4}(?:\.\d{1,2})?)/g)].map((m) => Number(m[1])).filter((n) => n > 0 && n < 2000).slice(0, 2)
  if (amounts.length === 0) return /\bfree\b/i.test(answer) ? { cost: 'Free', costUsd: 0 } : null
  const lo = Math.round(Math.min(...amounts))
  const hi = Math.round(Math.max(...amounts))
  return { cost: lo === hi ? `$${hi}` : `$${lo}–${hi}`, costUsd: hi }
}

/** Look up real per-person prices for ideas that haven't been priced yet. */
async function priceMissing(tools: ActionTools, planId: string, city: string): Promise<void> {
  const ideas = await tools.query<IdeaRow>('ideas', { where: { planId } })
  if (!ideas.success) throw new Error(ideas.error)
  const todo = ideas.data.records.filter((r) => !r.data.costSource).slice(0, MAX_PRICE)
  await Promise.all(
    todo.map(async (idea) => {
      const res = await tools.integration<{ answer?: unknown; citations?: { url?: string }[] }>('exa/answer', {
        query: `How much does it cost per adult to visit or eat at "${idea.data.title}" in ${city}? Give the typical price in US dollars, or say it is free.`,
      })
      if (!res.success) throw new Error(`Price lookup failed: ${res.error}`)
      const answer = typeof res.data.answer === 'string' ? res.data.answer : JSON.stringify(res.data.answer ?? '')
      const price = parsePrice(answer)
      const source = res.data.citations?.[0]?.url ?? 'looked-up'
      const upd = await tools.update<IdeaRow>(
        'ideas',
        idea.recordId,
        price ? { ...price, costSource: source } : { cost: 'Price unknown', costSource: source },
      )
      if (!upd.success) throw new Error(upd.error)
    }),
  )
}

/** Fill in real prices and map pins for ideas that don't have them yet. */
const enrichIdeas: ActionHandler<Env> = async ({ params, tools, userId, env }) => {
  if (isAnonymousUserId(userId)) return fail('Sign in required')
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const plan = await loadPlan(tools, planId)
  if (!plan) return fail('Plan not found')
  try {
    await priceMissing(tools, planId, plan.city)
    return { success: true, data: { located: await locateMissing(tools, env, planId, plan.city) } }
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err))
  }
}

function parseMembers(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return []
  try {
    const list: unknown = JSON.parse(raw)
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const CHILD_COLLECTIONS = ['ideas', 'votes', 'rsvps'] as const

/**
 * Opening a plan's link joins it: the caller is added to the plan's members
 * and to the members of every idea, vote and RSVP in it, which is what lets
 * the 'collaborator' read rule show them the plan. The link (an unguessable
 * record id) is the invite. Also backfills planKey for older plans.
 */
const joinPlan: ActionHandler<Env> = async ({ params, tools, userId }) => {
  if (isAnonymousUserId(userId)) return fail('Sign in required')
  const planId = planIdFrom(params)
  if (!planId) return fail('planId is required')
  const got = await tools.get<PlanRow>('plans', planId)
  if (!got.success) return fail('Plan not found')
  const plan = got.data.record.data

  const members = [...new Set([got.data.record.createdBy, ...parseMembers(plan.members), userId])]
  const membersJson = JSON.stringify(members)
  if (plan.members !== membersJson || plan.planKey !== planId) {
    const upd = await tools.update<PlanRow>('plans', planId, { members: membersJson, planKey: planId })
    if (!upd.success) return fail(upd.error)
  }

  for (const collection of CHILD_COLLECTIONS) {
    const rows = await tools.query<{ members?: string }>(collection, { where: { planId }, limit: 500 })
    if (!rows.success) return fail(rows.error)
    for (const row of rows.data.records) {
      const current = parseMembers(row.data.members)
      if (members.every((m) => current.includes(m))) continue
      const upd = await tools.update(collection, row.recordId, {
        members: JSON.stringify([...new Set([...current, ...members])]),
      })
      if (!upd.success) return fail(upd.error)
    }
  }
  return { success: true, data: { members: members.length } }
}

export const actions: Record<string, ActionHandler<Env>> = {
  joinPlan,
  enrichIdeas,
  sendPlanEmail,
  fetchWeather,
  suggestPlaces,
  draftItinerary,
}
