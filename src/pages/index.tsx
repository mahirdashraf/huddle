/**
 * Landing page — a STATIC page (no DeepSpace providers), prerendered at build.
 * Keep it renderable without a browser: no window/document during render,
 * animations in CSS only.
 */

import { Link } from 'react-router-dom'
import { CloudSun, Search, Sparkles, ThumbsUp, Users } from 'lucide-react'
import { Seo } from '../components/Seo'
import { seo } from '../seo'

const steps = [
  { icon: Users, title: 'Share one link', body: 'Start a plan for a city and a day. Friends open the link and they are in.' },
  { icon: ThumbsUp, title: 'Pitch and vote live', body: 'Everyone adds ideas and votes. Counts update on every screen instantly.' },
  { icon: Sparkles, title: 'Get the day planned', body: 'Huddle checks the forecast, finds real places, and drafts a schedule from the winners.' },
]

const sampleIdeas = [
  { title: 'Piedmont Park picnic', votes: 4, who: ['A', 'J', 'M', 'S'], top: true },
  { title: 'Ponce City Market rooftop', votes: 3, who: ['J', 'M', 'R'] },
  { title: 'High Museum', votes: 1, who: ['A'] },
]

export default function Landing() {
  return (
    <>
      <Seo {...seo} path="/" />
      <div data-testid="static-landing" className="min-h-screen overflow-hidden bg-background text-foreground">
        <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <span className="font-display text-2xl font-bold text-primary">Huddle</span>
          <Link to="/home" className="text-sm font-medium text-muted-foreground hover:text-foreground">
            Sign in
          </Link>
        </header>

        <main className="mx-auto grid max-w-6xl items-center gap-14 px-6 pb-20 pt-8 md:grid-cols-[1.05fr_1fr] md:pt-16">
          <section className="animate-rise">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Group plans, actually planned
            </p>
            <h1 className="font-display text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
              It's time the trip
              <br />
              <span className="text-primary">made it out of the group&nbsp;chat.</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg text-muted-foreground">
              Start a plan, share the link, and everyone pitches ideas and votes in real time. Huddle
              checks the weather, finds real places in your city, and turns the group's top picks into
              a schedule for the day.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to="/home"
                className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-transform hover:-translate-y-0.5"
              >
                Start a plan, it's free
              </Link>
              <span className="text-sm text-muted-foreground">Sign in with GitHub or Google</span>
            </div>
          </section>

          <section aria-label="Example plan" className="animate-rise relative" style={{ animationDelay: '120ms' }}>
            <div className="absolute -inset-6 -z-10 rotate-3 rounded-[2rem] bg-gradient-to-br from-[#ffc447]/50 via-[#ff97cf]/40 to-[#b1abf0]/50" />
            <div className="rounded-2xl border border-border bg-card p-5 shadow-xl">
              <div className="rounded-xl bg-gradient-to-br from-[#3d81e9] via-[#5f78e6] to-[#8b74e0] p-4 text-white">
                <p className="text-xs uppercase tracking-wider opacity-80">Sat, Dec 5 · Atlanta</p>
                <p className="font-display text-2xl font-bold">Roommates day out</p>
                <div className="mt-3 flex items-center gap-2 text-sm">
                  <CloudSun className="h-4 w-4" /> 61° / 44° · clear sky
                </div>
              </div>
              <ul className="mt-4 flex flex-col gap-2">
                {sampleIdeas.map((idea) => (
                  <li key={idea.title} className="flex items-center gap-3 rounded-lg border border-border p-3">
                    <span className={`flex h-9 w-9 items-center justify-center rounded-md text-sm font-semibold ${idea.top ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                      {idea.votes}
                    </span>
                    <span className="flex-1 text-sm font-medium">
                      {idea.title}
                      {idea.top && <span className="ml-2 rounded-full bg-[#ffc447] text-[#1f2140] px-2 py-0.5 text-[10px] font-semibold">TOP PICK</span>}
                    </span>
                    <span className="flex -space-x-1.5">
                      {idea.who.map((w, i) => (
                        <span key={i} className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-[#ff97cf] text-[10px] font-semibold text-[#1f2140]">
                          {w}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex items-center gap-2 rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                <Search className="h-3.5 w-3.5" /> Found 5 places for "outdoors" in Atlanta
              </div>
            </div>
          </section>
        </main>

        <section className="border-t border-border bg-card/60">
          <div className="mx-auto grid max-w-6xl gap-8 px-6 py-14 sm:grid-cols-3">
            {steps.map((s, i) => (
              <div key={s.title}>
                <div className="mb-3 flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-secondary text-primary">
                    <s.icon className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-semibold text-muted-foreground">STEP {i + 1}</span>
                </div>
                <h2 className="font-display text-xl font-bold">{s.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{s.body}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  )
}
