'use client'

import { useEffect, useState, type ComponentProps } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useLocalAuth } from '@/contexts/LocalAuthProvider'
import { AuthBrandingPanel } from './AuthBrandingPanel'
import styles from './AuthCard.module.css'

export function AuthCard({ children }: { children: React.ReactNode }) {
  return (
    <div className={`auth-page ${styles.canvas} flex min-h-dvh items-center justify-center px-4 py-6 sm:px-8 sm:py-10`}>
      <main className={`auth-card ${styles.shell} w-full max-w-[960px] overflow-hidden rounded-[24px] border border-[var(--ui-border)]`}>
        <AuthBrandingPanel />
        <div className={styles.formPanel}>{children}</div>
      </main>
    </div>
  )
}

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const { workspace, isLoading } = useLocalAuth()
  const isAuthenticated = workspace !== null
  useEffect(() => {
    if (isAuthenticated) router.replace('/dashboard')
  }, [isAuthenticated, router])

  if (isLoading || isAuthenticated) return <AuthCard><AuthLoading /></AuthCard>
  if (window.isSecureContext === false) {
    return <AuthCard>
      <h1 className="text-center text-2xl font-bold">Sign-in needs a secure connection</h1>
      <p className="mt-3 text-center text-sm text-[var(--muted-foreground)]">On the PC running BySyNC, open localhost. On another device, open BySyNC over HTTPS.</p>
      <a href="http://localhost:3000/login" className="mt-5 block text-center text-sm font-semibold text-[var(--primary)] hover:underline">Open localhost on this PC</a>
    </AuthCard>
  }
  return children
}

export function AuthLoading() {
  return <p role="status" className="flex items-center justify-center gap-2 py-4 text-sm text-[var(--muted-foreground)]">
    <Loader2 aria-hidden size={16} className="animate-spin" /> Checking your session…
  </p>
}

interface AuthFieldProps extends Pick<ComponentProps<'input'>, 'id' | 'type' | 'name' | 'autoComplete' | 'placeholder' | 'value' | 'onChange' | 'readOnly' | 'autoFocus' | 'defaultValue' | 'className'> {
  label: string
}

export function AuthField({ label, type, className, ...props }: AuthFieldProps) {
  const [visible, setVisible] = useState(false)
  const isPassword = type === 'password'
  return (
    <div>
      <label htmlFor={props.id} className={className ?? "mb-1.5 block text-sm font-semibold text-[var(--foreground)]"}>{label}</label>
      <div className="relative">
        <input
          {...props}
          type={isPassword && visible ? 'text' : type}
          required
          className={`h-12 w-full rounded-xl border border-[var(--ui-border)] bg-[var(--surface)] px-3 text-[15px] text-[var(--foreground)] outline-none transition-colors placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--focus-ring)] ${isPassword ? 'pr-12' : ''}`}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setVisible(value => !value)}
            aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
            aria-controls={props.id}
            className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            {visible ? <EyeOff aria-hidden size={16} /> : <Eye aria-hidden size={16} />}
          </button>
        )}
      </div>
    </div>
  )
}

export function AuthError({ message }: { message: string }) {
  return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>
}

export function AuthSubmit({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={busy} className="auth-primary-button flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60">
      {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
      {children}
      {!busy && <ArrowUpRight aria-hidden size={16} />}
    </button>
  )
}
