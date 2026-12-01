/**
 * Huddle schemas — a plan, the ideas proposed for it, and one vote row per
 * (user, idea). Votes are their own rows (not a counter on the idea) so two
 * people voting at once never overwrite each other, and "own" delete lets a
 * voter take back only their own vote.
 *
 * Plans are shared by link, but a row is only readable by its creator and the
 * users listed in its `members` column ('collaborator' rule). Opening a plan's
 * link calls the joinPlan action, which adds the caller to the plan and to all
 * of its ideas, votes and RSVPs. Nobody can list or read plans they never
 * joined. Weather and itinerary are written by server actions, which run with
 * RBAC off, so members only update rows they created.
 */

import type { CollectionSchema } from 'deepspace/schema'

const sharedPermissions = {
  viewer: { read: 'collaborator', create: false, update: false, delete: false },
  member: { read: 'collaborator', create: true, update: 'own', delete: 'own' },
  admin: { read: true, create: true, update: true, delete: true },
} as const

export const plansSchema: CollectionSchema = {
  name: 'plans',
  collaboratorsField: 'members',
  columns: [
    /** JSON array of user ids who joined the plan; only they (and the row's creator) can read the row */
    { name: 'members', storage: 'text', interpretation: 'plain' },
    { name: 'title', storage: 'text', interpretation: 'plain' },
    { name: 'city', storage: 'text', interpretation: 'plain' },
    /** YYYY-MM-DD */
    { name: 'date', storage: 'text', interpretation: 'plain' },
    { name: 'vibe', storage: 'text', interpretation: 'plain' },
    { name: 'hostName', storage: 'text', interpretation: 'plain' },
    /** JSON: WeatherSummary, written by the fetchWeather action */
    { name: 'weather', storage: 'text', interpretation: 'plain' },
    /** Plain text itinerary, written by the draftItinerary action */
    { name: 'itinerary', storage: 'text', interpretation: 'plain' },
    /** HH:MM window the day must fit in */
    { name: 'startTime', storage: 'text', interpretation: 'plain' },
    { name: 'endTime', storage: 'text', interpretation: 'plain' },
    /** 'open' while the group is voting, 'locked' once the host commits */
    { name: 'status', storage: 'text', interpretation: 'plain' },
    /** ISO time the final plan was emailed, written by sendPlanEmail */
    { name: 'emailedAt', storage: 'text', interpretation: 'plain' },
    /** Copy of the record id, so a page can subscribe to exactly one plan
     *  (live queries filter on data columns, not the record id). */
    { name: 'planKey', storage: 'text', interpretation: 'plain' },
    /** Per-person budget in USD; 0 means no limit */
    { name: 'budget', storage: 'number', interpretation: 'plain' },
    /** Server-computed per-person total of the drafted itinerary */
    { name: 'itineraryCost', storage: 'number', interpretation: 'plain' },
  ],
  permissions: { ...sharedPermissions },
}

export const ideasSchema: CollectionSchema = {
  name: 'ideas',
  collaboratorsField: 'members',
  columns: [
    /** JSON array of user ids who joined the plan; only they (and the row's creator) can read the row */
    { name: 'members', storage: 'text', interpretation: 'plain' },
    { name: 'planId', storage: 'text', interpretation: 'plain' },
    { name: 'title', storage: 'text', interpretation: 'plain' },
    { name: 'note', storage: 'text', interpretation: 'plain' },
    { name: 'url', storage: 'text', interpretation: 'plain' },
    /** 'member' | 'search' */
    { name: 'source', storage: 'text', interpretation: 'plain' },
    { name: 'authorName', storage: 'text', interpretation: 'plain' },
    /** Per-person cost for display, e.g. "Free", "$45–55" */
    { name: 'cost', storage: 'text', interpretation: 'plain' },
    /** Conservative (upper) per-person cost in USD used for budget math */
    { name: 'costUsd', storage: 'number', interpretation: 'plain' },
    /** Page the price was found on; empty until the price is looked up */
    { name: 'costSource', storage: 'text', interpretation: 'plain' },
    /** Coordinates from OpenStreetMap, written by the locateIdeas action */
    { name: 'lat', storage: 'number', interpretation: 'plain' },
    { name: 'lon', storage: 'number', interpretation: 'plain' },
  ],
  permissions: { ...sharedPermissions },
}

export const votesSchema: CollectionSchema = {
  name: 'votes',
  collaboratorsField: 'members',
  columns: [
    /** JSON array of user ids who joined the plan; only they (and the row's creator) can read the row */
    { name: 'members', storage: 'text', interpretation: 'plain' },
    { name: 'planId', storage: 'text', interpretation: 'plain' },
    { name: 'ideaId', storage: 'text', interpretation: 'plain' },
    { name: 'voterName', storage: 'text', interpretation: 'plain' },
  ],
  permissions: {
    viewer: { read: 'collaborator', create: false, update: false, delete: false },
    member: { read: 'collaborator', create: true, update: false, delete: 'own' },
    admin: { read: true, create: true, update: true, delete: true },
  },
}

/** One row per (user, plan). Email addresses are never stored here; the
 *  sendPlanEmail action looks them up server-side from `users`. */
export const rsvpsSchema: CollectionSchema = {
  name: 'rsvps',
  collaboratorsField: 'members',
  columns: [
    /** JSON array of user ids who joined the plan; only they (and the row's creator) can read the row */
    { name: 'members', storage: 'text', interpretation: 'plain' },
    { name: 'planId', storage: 'text', interpretation: 'plain' },
    /** 'going' | 'maybe' | 'out' */
    { name: 'status', storage: 'text', interpretation: 'plain' },
    { name: 'name', storage: 'text', interpretation: 'plain' },
  ],
  permissions: { ...sharedPermissions },
}
