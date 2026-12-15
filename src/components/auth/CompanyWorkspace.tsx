'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocalAuth } from '@/contexts/LocalAuthProvider'
import { canManageCompany, changeMember, updateCompanyName, type MemberAction, type PublicUser, type Role, type Workspace } from '@/lib/auth/localAuth'
import { AuthCard, AuthError, AuthField, AuthLoading } from './AuthForm'

const roles: Record<Role, string> = { owner: 'Company Owner', admin: 'Company Admin', employee: 'Employee' }
const panel = 'rounded-2xl border border-[var(--ui-border)] bg-[var(--surface-raised)] p-5 shadow-sm'
const secondaryButton = 'rounded-lg border border-[var(--ui-border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50'

export function CompanyWorkspace({ management = false }: { management?: boolean }) {
  const router = useRouter()
  const { workspace, isLoading, logout } = useLocalAuth()
  const [error, setError] = useState('')
  const canManage = !!workspace && canManageCompany(workspace.user)

  useEffect(() => {
    if (isLoading) return
    if (!workspace) router.replace('/login')
    else if (management && !canManage) router.replace('/dashboard')
  }, [canManage, isLoading, management, router, workspace])

  if (isLoading || !workspace || (management && !canManage)) {
    return <AuthCard><AuthLoading /></AuthCard>
  }

  return (
    <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--foreground)]">
      <header className="border-b border-[var(--ui-border)] bg-[var(--surface-raised)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-4 py-3 sm:px-6">
          <Link href="/dashboard" className="rounded-lg px-2 py-1" aria-label="BySyNC company home">
            <Image src="/loop-mark.svg" alt="" width={38} height={23} unoptimized />
          </Link>
          <nav aria-label="Company workspace" className="flex flex-1 flex-wrap gap-4 text-sm font-semibold">
            <Link href="/dashboard" aria-current={management ? undefined : 'page'}>Dashboard</Link>
            {canManage && <Link href="/dashboard?tab=company-management" aria-current={management ? 'page' : undefined}>Company Management</Link>}
          </nav>
          <button type="button" className={secondaryButton} onClick={() => {
            try { logout() } catch (cause) { setError(errorMessage(cause)) }
          }}>Sign out</button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        {error && <AuthError message={error} />}
        <header>
          <h1 className="break-words text-2xl font-bold">{management ? 'Company Management' : workspace.company.name}</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">{workspace.company.domain}</p>
        </header>
        {management ? <CompanyManagement key={workspace.company.id} workspace={workspace} /> : <section className={panel}>
          <h2 className="text-lg font-semibold">Your profile</h2>
          <p className="mt-2 break-words font-medium">{workspace.user.fullName}</p>
          <p className="break-words text-sm text-[var(--muted-foreground)]">{workspace.user.email}</p>
          <p className="mt-2 text-sm">{roles[workspace.user.role]}</p>
          <p className="mt-4 text-sm text-[var(--muted-foreground)]">This company workspace is stored in this browser. Live chat, projects and tasks belong to the connected workspace.</p>
        </section>}
      </main>
    </div>
  )
}

function errorMessage(cause: unknown) {
  return cause instanceof Error ? cause.message : 'The change could not be saved. Please try again.'
}

function CompanyManagement({ workspace }: { workspace: Workspace }) {
  const { refresh } = useLocalAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const employees = workspace.members.filter(member => member.role !== 'owner')
  const pending = employees.filter(member => member.status === 'pending')
  const active = employees.filter(member => member.status === 'active')
  const suspended = employees.filter(member => member.status === 'suspended')
  const counts = [
    ['Total Employees', employees.length],
    ['Active Employees', active.length],
    ['Pending Join Requests', pending.length],
    ['Suspended Employees', suspended.length],
  ] as const

  async function save(change: () => Promise<void>, message: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await change()
      refresh()
      setNotice(message)
    } catch (cause) {
      refresh()
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  function memberButton(member: PublicUser, action: MemberAction, label: string) {
    return <button type="button" disabled={busy} className={secondaryButton} onClick={() => {
      void save(() => changeMember(member.id, action), 'Employee account updated.')
    }}>{label}</button>
  }

  function canManageMember(member: PublicUser) {
    return workspace.user.role === 'owner' || member.role === 'employee'
  }

  return <>
    {error && <AuthError message={error} />}
    {notice && <p role="status" className="text-sm font-medium">{notice}</p>}
    <section className={panel}>
      <h2 className="mb-3 text-lg font-semibold">Company Profile</h2>
      <p className="mb-3 text-sm text-[var(--muted-foreground)]">Registered domain <strong className="break-words text-[var(--foreground)]">{workspace.company.domain}</strong></p>
      <form className="flex max-w-lg flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault()
        const name = String(new FormData(event.currentTarget).get('name') ?? '')
        void save(() => updateCompanyName(name), 'Company profile saved.')
      }}>
        <AuthField key={workspace.company.name} id="manage-company-name" name="name" label="Company name" defaultValue={workspace.company.name} />
        <button type="submit" disabled={busy} className={secondaryButton}>Save company name</button>
      </form>
    </section>
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {counts.map(([label, count]) => <div key={label} className={panel}>
        <dt className="text-sm text-[var(--muted-foreground)]">{label}</dt>
        <dd className="mt-1 text-xl font-bold">{count}</dd>
      </div>)}
    </dl>
    <section id="join-requests" className={panel}>
      <h2 className="text-lg font-semibold">Pending Join Requests</h2>
      {pending.length ? <ul className="mt-2 divide-y divide-[var(--ui-border)]">
        {pending.map(member => <MemberRow key={member.id} member={member}>
          {memberButton(member, 'approve', 'Approve')}
          {memberButton(member, 'reject', 'Reject')}
        </MemberRow>)}
      </ul> : <p className="mt-2 text-sm text-[var(--muted-foreground)]">No pending requests.</p>}
    </section>
    <section className={panel}>
      <h2 className="text-lg font-semibold">Employee Management</h2>
      <ul className="mt-2 divide-y divide-[var(--ui-border)]">
        {workspace.members.map(member => <MemberRow key={member.id} member={member}>
          {canManageMember(member) && member.role !== 'owner' && member.status === 'active' && memberButton(member, 'suspend', 'Suspend account')}
          {canManageMember(member) && member.status === 'suspended' && memberButton(member, 'reactivate', 'Reactivate account')}
        </MemberRow>)}
      </ul>
    </section>
    {workspace.user.role === 'owner' && <section className={panel}>
      <h2 className="text-lg font-semibold">Role Management</h2>
      {active.length ? <ul className="mt-2 divide-y divide-[var(--ui-border)]">
        {active.map(member => <MemberRow key={member.id} member={member}>
          {member.role === 'admin' ? memberButton(member, 'demote', 'Make employee') : memberButton(member, 'promote', 'Make admin')}
        </MemberRow>)}
      </ul> : <p className="mt-2 text-sm text-[var(--muted-foreground)]">Approved employees will appear here.</p>}
    </section>}
  </>
}

function MemberRow({ member, children }: { member: PublicUser; children?: React.ReactNode }) {
  return <li className="flex flex-wrap items-center justify-between gap-3 py-3">
    <div className="min-w-0">
      <p className="break-words font-semibold">{member.fullName}</p>
      <p className="break-words text-sm text-[var(--muted-foreground)]">{member.email}</p>
      <p className="mt-1 text-xs capitalize text-[var(--muted-foreground)]">
        {roles[member.role]} · {member.status} · <time dateTime={member.createdAt}>{new Date(member.createdAt).toLocaleDateString()}</time>
      </p>
    </div>
    <div className="flex flex-wrap gap-2">{children}</div>
  </li>
}
