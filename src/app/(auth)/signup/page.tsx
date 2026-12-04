'use client'

export const dynamic = 'force-dynamic'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { Loader2, Mail, Lock, User, KeyRound, ArrowLeft } from 'lucide-react'
import { COMPANY_EMAIL_ERROR, isCompanyEmail } from '@/lib/auth/companyEmail'

export default function SignupPage() {
  const router = useRouter()

  const [step, setStep] = useState<'details' | 'otp'>('details')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [otpCode, setOtpCode] = useState('')

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [infoMsg, setInfoMsg] = useState<string | null>(null)

  // Step 1: Send OTP via Hostinger SMTP (info@Bytechsol.com)
  const handleSendOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const normalizedEmail = email.trim().toLowerCase()
    if (!isCompanyEmail(normalizedEmail)) { setError(COMPANY_EMAIL_ERROR); return }
    setLoading(true)

    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail, displayName: displayName.trim() }),
      })

      const text = await res.text()
      let data: Record<string, unknown> = {}
      try {
        data = text ? JSON.parse(text) : {}
      } catch {
        throw new Error('Server returned an unexpected response. Please try again.')
      }

      if (!res.ok) {
        throw new Error((data.error as string) || 'Failed to send verification code')
      }

      setEmail(normalizedEmail)
      setInfoMsg(`Verification code sent to ${normalizedEmail} from info@Bytechsol.com`)
      setStep('otp')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }

  // Step 2: Verify OTP & Create Account
  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      const res = await fetch('/api/auth/signup-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), code: otpCode.trim(), password }),
      })

      const text = await res.text()
      let data: Record<string, unknown> = {}
      try {
        data = text ? JSON.parse(text) : {}
      } catch {
        throw new Error('Server returned an unexpected response. Please try again.')
      }

      if (!res.ok) {
        throw new Error((data.error as string) || 'Failed to verify code')
      }

      setPassword('')
      setOtpCode('')
      router.push(data.redirectTo === '/login' ? '/login' : '/')
      router.refresh()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Verification failed')
    } finally {
      setLoading(false)
    }
  }

  const focusStyle = (e: React.FocusEvent<HTMLInputElement>) => (e.target.style.borderColor = '#000000')
  const blurStyle  = (e: React.FocusEvent<HTMLInputElement>) => (e.target.style.borderColor = '#E5E7EB')

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-[var(--surface-subtle)]">
      <div className="w-full max-w-sm">

        {/* Logo */}
        <div className="flex justify-center mb-8">
          <Image src="/loop-mark.svg" alt="Loop" width={102} height={60} priority />
        </div>

        <div className="bg-[var(--surface)] border border-[var(--ui-border)] rounded-2xl p-6 shadow-xs">
          {step === 'details' ? (
            <>
              <h1 className="text-lg font-bold text-[var(--foreground)] mb-1">Create your account</h1>
              <p className="text-sm text-[var(--muted-foreground)] mb-6">Join your team on Loop</p>

              <form onSubmit={handleSendOTP} className="space-y-4">
                {error && (
                  <div role="alert" className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
                    {error}
                  </div>
                )}

                <div>
                  <label htmlFor="signup-name" className="block text-xs font-medium text-[var(--secondary-foreground)] mb-1.5">Full name</label>
                  <div className="relative">
                    <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
                    <input id="signup-name" type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Jane Doe" required
                      className="w-full pl-9 pr-3 h-9 text-sm border border-[var(--ui-border)] rounded-lg focus:outline-none transition-colors text-black bg-[var(--surface)]"
                      onFocus={focusStyle} onBlur={blurStyle} />
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-email" className="block text-xs font-medium text-[var(--secondary-foreground)] mb-1.5">Work email</label>
                  <div className="relative">
                    <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
                    <input id="signup-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@Bytechsol.com" required
                      className="w-full pl-9 pr-3 h-9 text-sm border border-[var(--ui-border)] rounded-lg focus:outline-none transition-colors text-black bg-[var(--surface)]"
                      onFocus={focusStyle} onBlur={blurStyle} />
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-password" className="block text-xs font-medium text-[var(--secondary-foreground)] mb-1.5">Password</label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
                    <input id="signup-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 8 characters" required minLength={8}
                      className="w-full pl-9 pr-3 h-9 text-sm border border-[var(--ui-border)] rounded-lg focus:outline-none transition-colors text-black bg-[var(--surface)]"
                      onFocus={focusStyle} onBlur={blurStyle} />
                  </div>
                </div>

                <button
                  type="submit" disabled={loading}
                  className="w-full h-9 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                  style={{ background: '#000000' }}
                >
                  {loading && <Loader2 size={14} className="animate-spin" />}
                  Send Verification Code
                </button>
              </form>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => { setStep('details'); setError(null) }}
                className="flex items-center gap-1 text-xs text-[var(--muted-foreground)] hover:text-black mb-4 transition-colors cursor-pointer"
              >
                <ArrowLeft size={13} /> Back
              </button>

              <h1 className="text-lg font-bold text-[var(--foreground)] mb-1">Enter Verification Code</h1>
              <p className="text-xs text-[var(--muted-foreground)] mb-6">
                We sent a 6-digit verification code from <strong>info@Bytechsol.com</strong> to <strong>{email}</strong>.
              </p>

              {infoMsg && (
                <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 mb-4">
                  {infoMsg}
                </div>
              )}

              {error && (
                <div role="alert" className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5 mb-4">
                  {error}
                </div>
              )}

              <form onSubmit={handleVerifyOTP} className="space-y-4">
                <div>
                  <label htmlFor="signup-code" className="block text-xs font-medium text-[var(--secondary-foreground)] mb-1.5">6-Digit Code</label>
                  <div className="relative">
                    <KeyRound size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
                    <input id="signup-code" type="text" value={otpCode} onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456" maxLength={6} required autoFocus
                      className="w-full pl-9 pr-3 h-10 text-base font-mono tracking-widest border border-[var(--ui-border)] rounded-lg focus:outline-none transition-colors text-center text-black bg-[var(--surface)]"
                      onFocus={focusStyle} onBlur={blurStyle} />
                  </div>
                </div>

                <button
                  type="submit" disabled={loading}
                  className="w-full h-9 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                  style={{ background: '#000000' }}
                >
                  {loading && <Loader2 size={14} className="animate-spin" />}
                  Verify & Create Account
                </button>
              </form>
            </>
          )}
        </div>

        <p className="text-center text-sm text-[var(--muted-foreground)] mt-4">
          Already have an account?{' '}
          <Link href="/login" className="font-semibold hover:underline text-[var(--foreground)]">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
