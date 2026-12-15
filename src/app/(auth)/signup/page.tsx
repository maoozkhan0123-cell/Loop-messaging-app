'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Building2, UsersRound } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { AuthCard, AuthError, AuthField, AuthSubmit, GuestOnly } from '@/components/auth/AuthForm'
import { joinCompany, registerCompany } from '@/lib/auth/localAuth'

type Mode = 'register' | 'join'

function SignupOption({ title, description, icon: Icon, onSelect }: {
  title: string
  description: string
  icon: typeof Building2
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={title}
      className="group flex w-full items-center gap-3 rounded-xl border border-[var(--ui-border)] p-3.5 text-left transition-colors hover:border-[#93b9e7] hover:bg-[#f5faff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e4efff] text-[var(--primary)]">
        <Icon aria-hidden size={19} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block text-xs leading-5 text-[var(--muted-foreground)]">{description}</span>
      </span>
      <ArrowRight aria-hidden size={16} className="shrink-0 text-[var(--primary)] transition-transform motion-safe:group-hover:translate-x-0.5" />
    </button>
  )
}

export default function SignupPage() {
  const [mode, setMode] = useState<Mode | null>(null)
  const [setupEmail, setSetupEmail] = useState('')

  useEffect(() => {
    const setup = new URLSearchParams(window.location.hash.slice(1))
    if (setup.get('mode') !== 'register') return
    setMode('register')
    setSetupEmail((setup.get('email') ?? '').trim().replace(/^mailto:/i, '').trim().toLowerCase())
  }, [])
  return (
    <GuestOnly>
      <AuthCard>
        {!mode ? <>
          <Link href="/login" prefetch={false} className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--primary)] hover:underline">
            <ArrowLeft aria-hidden size={16} />
            Back
          </Link>
          <h1 className="mb-2 text-[clamp(1.65rem,4vw,2.05rem)] font-bold leading-tight tracking-tight text-[var(--foreground)]">Create your account</h1>
          <p className="mb-5 text-sm leading-6 text-[var(--muted-foreground)]">Choose how you want to access a company workspace.</p>
          <div className="grid gap-3">
            <SignupOption title="Register a Company" description="Set up a workspace as the company owner." icon={Building2} onSelect={() => setMode('register')} />
            <SignupOption title="Join an Existing Company" description="Request access to your company workspace." icon={UsersRound} onSelect={() => setMode('join')} />
          </div>
        </> : <RegistrationForm key={mode} mode={mode} setupEmail={setupEmail} onBack={() => setMode(null)} />}
        <p className="mt-6 border-t border-[var(--ui-border)] pt-5 text-sm text-[var(--muted-foreground)]">
          Already have an account?{' '}
          <Link href="/login" prefetch={false} className="font-semibold text-[var(--primary)] hover:underline">Sign in</Link>
        </p>
      </AuthCard>
    </GuestOnly>
  )
}

function RegistrationForm({ mode, setupEmail, onBack }: { mode: Mode; setupEmail: string; onBack: () => void }) {
  const router = useRouter()
  const isCompany = mode === 'register'
  const [busy, setBusy] = useState(false)
  const [complete, setComplete] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || complete) return
    const form = new FormData(event.currentTarget)
    const get = (name: string) => String(form.get(name) ?? '')
    const password = get('password')
    if (!get('confirmation') || password !== get('confirmation')) {
      setError('Enter matching passwords.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const input = { fullName: get('fullName'), email: get('email'), password }
      if (isCompany) {
        await registerCompany({ ...input, name: get('companyName'), domain: get('domain') })
        setComplete(true)
        router.replace('/login?registered=1')
      } else {
        await joinCompany(input)
        setComplete(true)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to complete registration. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const title = isCompany ? 'Register a Company' : 'Join an Existing Company'

  return (
    <>
      <button type="button" onClick={onBack} disabled={busy} className="mb-3 text-sm font-semibold text-[var(--primary)] hover:underline">Back to registration options</button>
      <h1 className="mb-5 text-[clamp(1.65rem,4vw,2.05rem)] font-bold leading-tight tracking-tight text-[var(--foreground)]">{title}</h1>
      {complete ? <p role="status" className="rounded-lg border border-[var(--ui-border)] bg-[var(--surface-muted)] p-3 text-sm text-[var(--foreground)]">
        {isCompany ? 'Company registered. Taking you to sign in…' : 'Join request submitted. A company owner or admin must approve your account before you can sign in.'}
      </p> : <form noValidate onSubmit={submit} className="space-y-4">
        {isCompany && <>
          <AuthField id="company-name" name="companyName" label="Company name" autoComplete="organization" />
          <AuthField id="company-domain" name="domain" label="Company email domain" autoComplete="off" placeholder="example.com" defaultValue={setupEmail.split('@')[1] ?? ''} />
          <p className="text-xs text-[var(--muted-foreground)]">Enter the domain or paste a work email. Local registration does not verify domain ownership.</p>
        </>}
        <AuthField id="signup-name" name="fullName" label={isCompany ? 'Company owner full name' : 'Full name'} autoComplete="name" />
        <AuthField id="signup-email" name="email" label={isCompany ? 'Company admin email' : 'Company email'} type="email" autoComplete="username" placeholder="you@example.com" defaultValue={setupEmail} />
        <AuthField id="signup-password" name="password" label="Password" type="password" autoComplete="new-password" />
        <p className="text-xs text-[var(--muted-foreground)]">Use at least 8 characters with uppercase, lowercase, a number and a special character.</p>
        <AuthField id="signup-confirmation" name="confirmation" label="Confirm password" type="password" autoComplete="new-password" />
        {error && <AuthError message={error} />}
        <AuthSubmit busy={busy}>{busy ? 'Saving…' : isCompany ? 'Register Company' : 'Join Company'}</AuthSubmit>
      </form>}
    </>
  )
}
