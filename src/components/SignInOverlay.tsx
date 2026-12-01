import { AuthOverlay } from 'deepspace'

/** Huddle accounts are DeepSpace accounts. GitHub/Google create one on first
 *  sign-in; the email form only accepts an existing DeepSpace password. */
export const SIGN_IN_HINT =
  'New here? Continue with GitHub or Google and your account is created automatically. Email sign-in only works if you already have a DeepSpace account with a password.'

export function SignInOverlay({ onClose }: { onClose: () => void }) {
  return <AuthOverlay onClose={onClose} title="Sign in to Huddle" description={SIGN_IN_HINT} />
}
