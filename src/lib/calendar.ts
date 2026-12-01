/**
 * Calendar helpers shared by the worker (email + .ics route) and the client.
 *
 * Times are written as "floating" local times (no timezone): an outing in a
 * city is meant for people in that city, so 10:00 should read as 10:00 on
 * whatever device opens it, without needing the city's timezone.
 */

export interface CalendarPlan {
  title: string
  city: string
  date: string
  startTime?: string
  endTime?: string
  itinerary: string
}

export interface Stop {
  time: string
  activity: string
  why: string
}

const STOP_LINE = /^\d{1,2}:\d{2}/

export function parseStops(itinerary: string): { stops: Stop[]; notes: string[] } {
  const lines = itinerary.split('\n').map((l) => l.trim()).filter(Boolean)
  const stops = lines
    .filter((l) => STOP_LINE.test(l))
    .map((l) => {
      const [time = '', activity = '', ...why] = l.split(/\s+[-–—]\s+/)
      return { time, activity: activity || l, why: why.join(' - ') }
    })
  return { stops, notes: lines.filter((l) => !STOP_LINE.test(l)) }
}

function stamp(date: string, time: string): string {
  return `${date.replace(/-/g, '')}T${time.replace(':', '')}00`
}

function window(plan: CalendarPlan) {
  return { start: plan.startTime || '10:00', end: plan.endTime || '21:00' }
}

function details(plan: CalendarPlan, planUrl: string): string {
  return `${plan.itinerary}\n\nPlan in Huddle: ${planUrl}`
}

export function googleCalendarUrl(plan: CalendarPlan, planUrl: string): string {
  const { start, end } = window(plan)
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: plan.title,
    dates: `${stamp(plan.date, start)}/${stamp(plan.date, end)}`,
    details: details(plan, planUrl),
    location: plan.city,
  })
  return `https://calendar.google.com/calendar/render?${q.toString()}`
}

/** RFC 5545 text escaping + 75-octet line folding (approximated by chars). */
function icsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

function fold(line: string): string {
  const parts: string[] = []
  for (let i = 0; i < line.length; i += 73) parts.push((i ? ' ' : '') + line.slice(i, i + 73))
  return parts.join('\r\n')
}

export function buildIcs(plan: CalendarPlan, planId: string, planUrl: string): string {
  const { start, end } = window(plan)
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Huddle//Plan//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${planId}@huddle`,
    `DTSTAMP:${now}`,
    `DTSTART:${stamp(plan.date, start)}`,
    `DTEND:${stamp(plan.date, end)}`,
    `SUMMARY:${icsText(plan.title)}`,
    `LOCATION:${icsText(plan.city)}`,
    `DESCRIPTION:${icsText(details(plan, planUrl))}`,
    `URL:${planUrl}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .map(fold)
    .join('\r\n')
}
