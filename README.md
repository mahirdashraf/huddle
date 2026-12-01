# Huddle

Plan a group outing together. Start a plan for a city, a day and a time window, share the link, and everyone pitches ideas and votes in real time. Huddle finds real places, checks the weather, drafts a timed schedule from what the group voted for, and once the host locks it in, collects RSVPs and emails the final plan to everyone going.

Live: https://huddle-plans.app.space

## How it works

| Piece | DeepSpace primitive |
| --- | --- |
| Plans, ideas, votes, RSVPs | `RecordRoom` collections with per-role RBAC (`src/schemas/huddle-schemas.ts`), read live with `useQuery` and written with `useMutations` |
| Sign-in and identity | DeepSpace auth (GitHub / Google / email) |
| Weather, place search, schedule, email | Server actions in `src/actions/index.ts` calling DeepSpace integrations |

Each action writes its result back into records, so every open browser on a plan sees new places, the forecast and the itinerary arrive without polling.

### Integrations

- **openweathermap/forecast + geocoding**: forecast for the plan's date (3-hour steps within 5 days), and coordinates for longer-range lookups.
- **exa/search**: finds pages about the city and vibe.
- **exa/answer**: looks up each idea's real per-person price from a cited source. The server sums the drafted day's costs and retries once if it's over budget, then shows the total either way.
- **anthropic/chat-completion**: extracts named venues from those pages, and drafts the schedule inside the time window, favoring top-voted ideas and working around the weather.
- **email/send**: the host emails the locked plan to everyone who RSVP'd "going". Addresses are looked up server-side from `users` and never stored in or exposed through `rsvps`. One message per person, so recipients never see each other. The email links back to the plan and offers Google Calendar and `.ics` (Apple Calendar / Outlook) links. The `.ics` is served by `GET /api/calendar/:id.ics` without sign-in, only for locked plans.
- **Open-Meteo** (free, keyless public API, called directly): 6–16 day forecasts, and "same date last year" beyond that, labeled as an estimate.
- **OpenStreetMap Nominatim** (free, called directly, one request per second with an identifying User-Agent): coordinates for each idea, drawn on an OpenFreeMap vector map (free, no key) with MapLibre GL. The itinerary prompt gets the coordinates so it keeps nearby stops together.

### Data model

- `plans`: title, city, date, time window, per-person budget, vibe, weather (JSON), itinerary, status (`open` / `locked`), and `planKey`, a copy of the record id so a page can subscribe to exactly one plan (live queries filter on data columns, not the record id)
- `ideas`: one per suggestion, from a member or from web search, with a rough per-person cost and map coordinates
- `votes`: one row per (user, idea), so concurrent votes never overwrite each other and a voter can only remove their own vote
- `rsvps`: one row per (user, plan): going / maybe / out

Every plan, idea, vote and RSVP has a `members` column and uses the `'collaborator'` read rule, so only people who joined a plan can read it. Opening a plan's link calls the `joinPlan` action, which adds the caller to the plan and all its rows.

Server actions run with RBAC off, so they check the plan's lock state, sign-in, and (for email) that the caller is the host.

## Develop

```sh
npm install
npx deepspace dev start
npx deepspace deploy
```
