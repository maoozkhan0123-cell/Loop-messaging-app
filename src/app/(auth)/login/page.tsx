'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AuthCard, AuthError, AuthField, AuthLoading, AuthSubmit, GuestOnly } from '@/components/auth/AuthForm'
import { useLocalAuth } from '@/contexts/LocalAuthProvider'
import { checkLoginEmail, CompanyNotFoundError } from '@/lib/auth/localAuth'

export default function LoginPage() {
  return (
    <GuestOnly>
      <AuthCard>
        <Suspense fallback={<AuthLoading />}>
          <LoginForm />
        </Suspense>
      </AuthCard>
    </GuestOnly>
  )
}

function LoginForm() {
  const { login } = useLocalAuth()
  const accountCreated = useSearchParams().get('registered') === '1'
  const [email, setEmail] = useState('')
  const [emailChecked, setEmailChecked] = useState(false)
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [companyMissing, setCompanyMissing] = useState(false)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    setCompanyMissing(false)
    try {
      if (!emailChecked) {
        setEmail(checkLoginEmail(email))
        setEmailChecked(true)
        return
      }
      setBusy(true)
      await login(email, password, rememberMe)
    } catch (cause) {
      setCompanyMissing(cause instanceof CompanyNotFoundError)
      setError(cause instanceof Error ? cause.message : 'Unable to sign in. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function changeEmail() {
    setEmailChecked(false)
    setPassword('')
    setError('')
    setCompanyMissing(false)
  }

  return (
    <>
      <h1 className="mb-2 text-[clamp(1.7rem,4vw,2.2rem)] font-bold leading-tight tracking-tight text-[var(--foreground)]">
        {emailChecked ? 'Sign in to BySyNC' : 'Enter your email address to sign in'}
      </h1>
      <p className="mb-6 text-sm leading-6 text-[var(--muted-foreground)]">
        {emailChecked ? 'Enter your password to continue.' : 'Use the work email you registered with BySyNC.'}
      </p>
      {accountCreated && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Company registered. Sign in with your owner account.</p>}
      <form noValidate onSubmit={submit} className="space-y-4">
        <AuthField id="login-email" label="Company email" type="email" autoComplete="username" placeholder="name@work-email.com" value={email} readOnly={emailChecked} onChange={event => setEmail(event.target.value)} />
        {emailChecked && <>
          <button type="button" disabled={busy} onClick={changeEmail} className="text-sm font-semibold text-[var(--primary)] hover:underline">Change email</button>
          <AuthField id="login-password" label="Password" type="password" autoComplete="current-password" value={password} autoFocus onChange={event => setPassword(event.target.value)} />
          <label className="flex min-h-8 w-fit items-center gap-2 text-sm text-[var(--foreground)]">
            <input type="checkbox" checked={rememberMe} onChange={event => setRememberMe(event.target.checked)} className="size-4 accent-[var(--primary)]" />
            Remember me
          </label>
        </>}
        {error && <AuthError message={error} />}
        {companyMissing && <div className="space-y-2 rounded-lg border border-[var(--ui-border)] bg-[var(--surface-muted)] px-3 py-2.5 text-sm">
          <p className="text-[var(--foreground)]">To sign in locally, set up your company in this browser first. If you are joining as an employee, ask your company owner to complete setup.</p>
          <div className="flex flex-wrap gap-x-4 gap-y-2 font-semibold text-[var(--primary)]">
            <a href="https://loop-messaging-app-silk.vercel.app/login" className="hover:underline">Open hosted sign-in</a>
            <Link href={`/signup#mode=register&email=${encodeURIComponent(email)}`} prefetch={false} className="hover:underline">Set up local company</Link>
          </div>
        </div>}
        <AuthSubmit busy={busy}>{emailChecked ? busy ? 'Signing in…' : 'Sign in' : 'Sign in with email'}</AuthSubmit>
      </form>
      <p className="mt-6 border-t border-[var(--ui-border)] pt-5 text-sm text-[var(--muted-foreground)]">
        <span className="mr-1.5">New to BySyNC?</span>
        <Link href="/signup" prefetch={false} className="font-semibold text-[var(--primary)] hover:underline">Create an account</Link>
      </p>
    </>
  )
}
