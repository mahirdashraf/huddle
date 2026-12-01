import { useState } from 'react'
import { AuthOverlay } from 'deepspace'
import { CalendarPlus, CloudSun, ThumbsUp, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui'

/** Huddle accounts are DeepSpace accounts. GitHub/Google create one on first
 *  sign-in; the email form only accepts an existing DeepSpace password. */
export const SIGN_IN_HINT =
  'New here? Continue with GitHub or Google and your account is created automatically. Email sign-in only works if you already have a DeepSpace account with a password.'

export function SignInOverlay({ onClose }: { onClose: () => void }) {
  return <AuthOverlay onClose={onClose} title="Sign in to Huddle" description={SIGN_IN_HINT} />
}

const PERKS: { icon: LucideIcon; text: string; tint: string }[] = [
  { icon: ThumbsUp, text: 'Pitch ideas and vote live with friends', tint: 'bg-[#dbe8fc]' },
  { icon: CloudSun, text: 'Real places, prices and the forecast', tint: 'bg-[#fff1c7]' },
  { icon: CalendarPlus, text: 'A schedule that lands in your calendar', tint: 'bg-[#fde4f2]' },
]

/** Full-page sign-in prompt for signed-out visitors (plans home, invite links). */
export function SignInPrompt({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mx-auto flex max-w-lg flex-col px-4 py-12 sm:py-20">
      <div className="animate-rise overflow-hidden rounded-3xl border border-border bg-card shadow-xl shadow-primary/10">
        <div className="relative overflow-hidden bg-gradient-to-br from-[#3d81e9] via-[#5f78e6] to-[#8b74e0] px-7 pb-8 pt-7 text-white">
          <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-[#ff97cf]/40" />
          <div className="pointer-events-none absolute -bottom-14 right-24 h-32 w-32 rounded-full bg-[#ffc447]/40" />
          <p className="relative text-xs font-semibold uppercase tracking-widest opacity-80">{eyebrow}</p>
          <h1 className="font-display relative mt-1 text-4xl font-bold leading-tight">{title}</h1>
          <p className="relative mt-2 opacity-90">{subtitle}</p>
        </div>
        <div className="flex flex-col gap-5 p-7">
          <ul className="flex flex-col gap-3">
            {PERKS.map((p) => (
              <li key={p.text} className="flex items-center gap-3 text-sm font-medium">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${p.tint}`}>
                  <p.icon className="h-4 w-4 text-[#1f2140]" />
                </span>
                {p.text}
              </li>
            ))}
          </ul>
          <Button onClick={() => setOpen(true)} className="h-12 rounded-full text-base font-semibold">
            Sign in to continue
          </Button>
          <p className="text-center text-xs leading-relaxed text-muted-foreground">{SIGN_IN_HINT}</p>
        </div>
      </div>
      {open && <SignInOverlay onClose={() => setOpen(false)} />}
    </div>
  )
}
