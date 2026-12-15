import { pbkdf2Sync, webcrypto } from 'node:crypto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CompanyWorkspace } from '@/components/auth/CompanyWorkspace'
import { LocalAuthProvider } from '@/contexts/LocalAuthProvider'
import * as auth from '@/lib/auth/localAuth'
import LoginPage from '../login/page'
import SignupPage from './page'

const router = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams() }))
vi.mock('next/image', () => ({ default: ({ alt }: { alt: string }) => <span>{alt}</span> }))

vi.setConfig({ testTimeout: 15_000 })

const password = 'Example-pass1!'
const owner = { name: 'BytechSol LLC', domain: 'bytechsol.com', fullName: 'Company Owner', email: 'admin@bytechsol.com', password }
const employee = { fullName: 'New Teammate', email: 'maooz@bytechsol.com', password }
const second = { ...owner, name: 'Second Company', domain: 'second.example', email: 'admin@second.example' }
const key = 'bysync_local_workspace_v1'
const sessionKey = 'bysync_company_session_v1'

function renderAuth(children: React.ReactNode) {
  return render(<LocalAuthProvider>{children}</LocalAuthProvider>)
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto })
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
    request: async (_key: string, callback: () => void) => callback(),
  } })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('registers a company and signs in with two steps without external authentication requests', async () => {
  const fetch = vi.fn()
  const xhr = vi.spyOn(XMLHttpRequest.prototype, 'send')
  vi.stubGlobal('fetch', fetch)
  const signup = renderAuth(<SignupPage />)
  expect(screen.getByRole('button', { name: 'Join an Existing Company' })).toBeVisible()
  click('Register a Company')
  fill('Company name', owner.name)
  fill('Company email domain', ' OWNER@BYTECHSOL.COM ')
  fill('Company owner full name', owner.fullName)
  fill('Company admin email', owner.email.toUpperCase())
  fill('Password', password)
  fill('Confirm password', password)
  click('Register Company')
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?registered=1'))
  expect(auth.restoreSession()).toBeNull()
  expect(localStorage.getItem(key)).not.toContain(password)
  signup.unmount()

  const login = renderAuth(<LoginPage />)
  expect(screen.queryByRole('button', { name: 'Email me a magic link' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Password')).toBeNull()
  fill('Company email', 'mailto:' + owner.email)
  click('Sign in with email')
  fill('Password', password)
  click('Show password')
  expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Remember me' }))
  click('Sign in')
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/dashboard'))
  expect(localStorage.getItem(sessionKey)).not.toBeNull()
  login.unmount()

  renderAuth(<CompanyWorkspace />)
  expect(await screen.findByRole('heading', { name: owner.name })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Company Management' })).toBeVisible()
  click('Sign out')
  expect(router.replace).toHaveBeenCalledWith('/login')
  expect(auth.restoreSession()).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
  expect(xhr).not.toHaveBeenCalled()
})

it('accepts a join request, requires approval and protects management after employee sign-in', async () => {
  await auth.registerCompany(owner)
  const signup = renderAuth(<SignupPage />)
  click('Join an Existing Company')
  fill('Full name', employee.fullName)
  fill('Company email', employee.email)
  fill('Password', password)
  fill('Confirm password', 'Mismatch2!')
  click('Join Company')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter matching passwords.')
  fill('Confirm password', password)
  click('Join Company')
  expect(await screen.findByRole('status')).toHaveTextContent('A company owner or admin must approve')
  signup.unmount()
  await expect(auth.login(employee.email, password)).rejects.toThrow('pending company approval')
  expect(auth.restoreSession()).toBeNull()

  await auth.login(owner.email, password)
  const management = renderAuth(<CompanyWorkspace management />)
  expect(screen.getAllByText(/employee · pending/i).length).toBeGreaterThan(0)
  click('Approve')
  expect(await screen.findByRole('status')).toHaveTextContent('Employee account updated')
  expect(screen.getAllByText(/employee · active/i).length).toBeGreaterThan(0)
  click('Sign out')
  management.unmount()

  const session = await auth.login(employee.email, password)
  expect(session).toMatchObject({ company: { domain: owner.domain }, user: { role: 'employee' }, members: [] })
  expect(sessionStorage.getItem(sessionKey)).not.toBeNull()
  renderAuth(<CompanyWorkspace management />)
  expect(router.replace).toHaveBeenCalledWith('/dashboard')
  expect(screen.queryByRole('heading', { name: 'Company Management' })).toBeNull()
  await expect(auth.updateCompanyName('Unauthorized change')).rejects.toThrow('Company management access is required.')
})

it('rejects public domains, invalid formats, weak passwords, similar domains and duplicate registrations', async () => {
  await expect(auth.registerCompany({ ...owner, domain: 'gmail.com', email: 'admin@gmail.com' })).rejects.toThrow('Public email domains')
  await expect(auth.registerCompany({ ...owner, domain: 'https://bytechsol.com' })).rejects.toThrow('valid company domain')
  await expect(auth.registerCompany({ ...owner, domain: 'admin@another.example' })).rejects.toThrow('must use the company domain exactly')
  await expect(auth.registerCompany({ ...owner, email: 'admin@sub.bytechsol.com' })).rejects.toThrow('must use the company domain exactly')
  await expect(auth.registerCompany({ ...owner, password: 'weak' })).rejects.toThrow('at least 8 characters')
  await auth.registerCompany(owner)
  await expect(auth.registerCompany({ ...owner, domain: 'BYTECHSOL.COM' })).rejects.toThrow('This company is already registered.')
  for (const email of ['employee@gmail.com', 'employee@bytechsol.com.fake.com', 'employee@anothercompany.com']) {
    await expect(auth.joinCompany({ ...employee, email })).rejects.toThrow('No registered company')
  }
  await expect(auth.joinCompany({ ...employee, email: 'bad..email@bytechsol.com' })).rejects.toThrow('valid company email')
  await expect(auth.joinCompany({ ...employee, email: owner.email })).rejects.toThrow('already exists')
  const requests = await Promise.allSettled([
    auth.joinCompany(employee),
    auth.joinCompany({ ...employee, email: employee.email.toUpperCase() }),
  ])
  expect(requests.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  expect(requests.find(result => result.status === 'rejected')).toMatchObject({ reason: { message: 'An account with this email already exists. Please sign in instead.' } })
  expect(() => auth.checkLoginEmail('missing@bytechsol.com')).toThrow('No account found')
  await expect(auth.login(owner.email, 'Wrong-pass1!')).rejects.toThrow('Incorrect password')
})

it('isolates companies and permits only owners to grant or remove admin roles', async () => {
  await auth.registerCompany(owner)
  await auth.registerCompany(second)
  const secondSession = await auth.login(second.email, password)
  const foreignId = secondSession!.user.id
  auth.logout()
  await auth.joinCompany(employee)
  await auth.joinCompany({ ...employee, fullName: 'Rejected Teammate', email: 'reject@bytechsol.com' })
  await auth.login(owner.email, password)
  const workspace = auth.restoreSession()!
  expect(workspace.members.map(member => member.email)).toEqual([owner.email, employee.email, 'reject@bytechsol.com'])
  await expect(auth.changeMember(foreignId, 'suspend')).rejects.toThrow('cannot manage this account')
  const employeeId = workspace.members.find(member => member.email === employee.email)!.id
  const rejectedId = workspace.members.find(member => member.email === 'reject@bytechsol.com')!.id
  await auth.changeMember(rejectedId, 'reject')
  await auth.changeMember(employeeId, 'approve')
  await auth.changeMember(employeeId, 'promote')
  auth.logout()
  await expect(auth.login('reject@bytechsol.com', password)).rejects.toThrow('request was rejected')

  expect((await auth.login(employee.email, password))?.user.role).toBe('admin')
  await auth.updateCompanyName('BytechSol Updated')
  await expect(auth.changeMember(workspace.user.id, 'suspend')).rejects.toThrow('cannot manage this account')
  auth.logout()
  await auth.login(owner.email, password)
  expect(auth.restoreSession()?.company.name).toBe('BytechSol Updated')
  await auth.changeMember(employeeId, 'demote')
  auth.logout()
  const other = await auth.login(second.email, password)
  expect(other?.company.name).toBe(second.name)
  expect(other?.members).toHaveLength(1)
})

it('invalidates suspended sessions permanently and expires remembered sessions', async () => {
  await auth.registerCompany(owner)
  await auth.joinCompany(employee)
  const workspace = (await auth.login(owner.email, password))!
  const member = workspace.members.find(user => user.email === employee.email)!
  await auth.changeMember(member.id, 'approve')
  auth.logout()
  await auth.login(employee.email, password, true)
  const previousSession = localStorage.getItem(sessionKey)!
  auth.logout()
  await auth.login(owner.email, password)
  await auth.changeMember(member.id, 'suspend')
  await expect(auth.login(employee.email, password)).rejects.toThrow('account is suspended')
  await auth.changeMember(member.id, 'reactivate')
  auth.logout()

  localStorage.setItem(sessionKey, previousSession)
  expect(auth.restoreSession()).toBeNull()
  expect(localStorage.getItem(sessionKey)).toBeNull()
  await auth.login(employee.email, password, true)
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 24 * 60 * 60 * 1000)
  expect(auth.restoreSession()).toBeNull()
  clock.mockRestore()
})

it('guards guest routes and refuses to overwrite malformed workspace data', async () => {
  const route = renderAuth(<CompanyWorkspace management />)
  expect(router.replace).toHaveBeenCalledWith('/login')
  expect(screen.queryByRole('heading', { name: 'Company Management' })).toBeNull()
  route.unmount()

  localStorage.setItem(key, '{bad')
  expect(auth.restoreSession()).toBeNull()
  await expect(auth.registerCompany(owner)).rejects.toThrow('Local workspace data could not be read.')
  expect(localStorage.getItem(key)).toBe('{bad')
})

it('preserves an earlier local account after password verification and explicit company registration', async () => {
  const id = 'previous-local-owner'
  const salt = Buffer.alloc(16, 12)
  localStorage.setItem('bysync_local_users_v1:' + owner.email, JSON.stringify({
    id, email: owner.email, createdAt: new Date().toISOString(), passwordSalt: salt.toString('hex'),
    passwordHash: pbkdf2Sync(password, salt, 600_000, 32, 'sha256').toString('hex'),
  }))
  expect(() => auth.checkLoginEmail(owner.email)).toThrow('Your earlier local account was found.')
  await expect(auth.registerCompany({ ...owner, password: 'Wrong-pass1!' })).rejects.toThrow('original password')
  expect(auth.restoreSession()).toBeNull()
  await auth.registerCompany(owner)
  expect(auth.checkLoginEmail(owner.email)).toBe(owner.email)
  expect(await auth.login(owner.email, password)).toMatchObject({ user: { id, role: 'owner' } })
})

it('offers the hosted login and local signup when this browser has no company', () => {
  renderAuth(<LoginPage />)
  fill('Company email', owner.email)
  click('Sign in with email')
  expect(screen.getByRole('alert')).toHaveTextContent('No registered company')
  expect(screen.getByRole('link', { name: 'Open hosted sign-in' }))
    .toHaveAttribute('href', 'https://loop-messaging-app-silk.vercel.app/login')
  expect(screen.getByRole('link', { name: 'Set up local company' })).toHaveAttribute('href', '/signup#mode=register&email=admin%40bytechsol.com')
})

it('prefills setup from login, registers locally and signs in to the company', async () => {
  window.history.replaceState(null, '', '/signup#mode=register&email=admin%40bytechsol.com')
  try {
    const signup = renderAuth(<SignupPage />)
    expect(screen.getByLabelText('Company email domain')).toHaveValue(owner.domain)
    expect(screen.getByLabelText('Company admin email')).toHaveValue(owner.email)
    fill('Company name', owner.name)
    fill('Company owner full name', owner.fullName)
    fill('Password', password)
    fill('Confirm password', password)
    click('Register Company')
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?registered=1'))
    signup.unmount()
    renderAuth(<LoginPage />)
    fill('Company email', owner.email)
    click('Sign in with email')
    fill('Password', password)
    click('Sign in')
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/dashboard'))
  } finally {
    window.history.replaceState(null, '', '/')
  }
})
