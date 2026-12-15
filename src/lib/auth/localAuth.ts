export type Role = 'owner' | 'admin' | 'employee'
export type AccountStatus = 'active' | 'pending' | 'rejected' | 'suspended'

export interface Company {
  id: string
  name: string
  domain: string
  ownerId: string
  createdAt: string
  status: 'active'
}

export interface PublicUser {
  id: string
  companyId: string
  fullName: string
  email: string
  role: Role
  status: AccountStatus
  createdAt: string
}

interface User extends PublicUser {
  passwordHash: string
  passwordSalt: string
  revision: number
}

interface Store {
  companies: Company[]
  users: User[]
}

export interface Workspace {
  user: PublicUser
  company: Company
  members: PublicUser[]
  expiresAt: number
}

export type MemberAction = 'approve' | 'reject' | 'suspend' | 'reactivate' | 'promote' | 'demote'
type Registration = { fullName: string; email: string; password: string }

const LEGACY_ACCOUNT_PREFIX = 'bysync_local_users_v1:'
const STORE_KEY = 'bysync_local_workspace_v1'
const SESSION_KEY = 'bysync_company_session_v1'
const DUPLICATE_EMAIL = 'An account with this email already exists. Please sign in instead.'
const NO_COMPANY = 'No registered company was found for your email domain. Please contact your company administrator.'
export class CompanyNotFoundError extends Error {
  constructor(message = NO_COMPANY) {
    super(message)
    this.name = 'CompanyNotFoundError'
  }
}

const PUBLIC_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'outlook.com',
  'hotmail.com', 'hotmail.co.uk', 'live.com', 'msn.com', 'icloud.com', 'me.com',
  'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'mail.com', 'gmx.com',
  'gmx.de', 'yandex.com', 'zoho.com',
])

function normalizeEmail(email: string) {
  return email.trim().replace(/^mailto:/i, '').trim().toLowerCase()
}

function validDomain(domain: string) {
  return domain.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
}

function validEmail(email: string) {
  const parts = email.split('@')
  const [name, domain] = parts
  return parts.length === 2 && name.length <= 64 && email.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_{|}~-]+$/.test(name) && !/^\.|\.\.|\.$/.test(name) && validDomain(domain)
}

function companyForEmail(store: Store, email: string) {
  return store.companies.find(company => company.domain === email.split('@')[1])
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function validCompany(value: unknown): value is Company {
  return record(value) && typeof value.id === 'string' && typeof value.ownerId === 'string' &&
    typeof value.name === 'string' && typeof value.domain === 'string' && validDomain(value.domain) &&
    typeof value.createdAt === 'string' && value.status === 'active'
}

function validUser(value: unknown): value is User {
  return record(value) && typeof value.id === 'string' && typeof value.companyId === 'string' &&
    typeof value.fullName === 'string' && typeof value.email === 'string' && validEmail(value.email) &&
    typeof value.createdAt === 'string' && typeof value.revision === 'number' && Number.isSafeInteger(value.revision) &&
    (value.role === 'owner' || value.role === 'admin' || value.role === 'employee') &&
    (value.status === 'active' || value.status === 'pending' || value.status === 'rejected' || value.status === 'suspended') &&
    typeof value.passwordSalt === 'string' && /^[a-f0-9]{32}$/.test(value.passwordSalt) &&
    typeof value.passwordHash === 'string' && /^[a-f0-9]{64}$/.test(value.passwordHash)
}

function storage<T>(operation: () => T): T {
  try {
    return operation()
  } catch {
    throw new Error('Browser storage is unavailable. Enable it and try again.')
  }
}

function readStore(): Store {
  const raw = storage(() => window.localStorage.getItem(STORE_KEY))
  if (raw === null) return { companies: [], users: [] }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    throw new Error('Local workspace data could not be read.')
  }
  if (!record(data) || !Array.isArray(data.companies) || !Array.isArray(data.users) ||
    !data.companies.every(validCompany) || !data.users.every(validUser)) {
    throw new Error('Local workspace data could not be read.')
  }
  return { companies: data.companies, users: data.users }
}

function updateStore(update: (store: Store) => void) {
  if (typeof navigator === 'undefined' || !navigator.locks) {
    throw new Error('Use a browser with Web Locks support to change local workspace data.')
  }
  return navigator.locks.request(STORE_KEY, () => {
    const current = readStore()
    update(current)
    storage(() => window.localStorage.setItem(STORE_KEY, JSON.stringify(current)))
  })
}

function publicUser({ id, companyId, fullName, email, role, status, createdAt }: User): PublicUser {
  return { id, companyId, fullName, email, role, status, createdAt }
}

function browserCrypto() {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Open BySyNC on localhost or HTTPS to use local authentication.')
  }
  return window.crypto
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function hashPassword(password: string, salt: Uint8Array<ArrayBuffer>) {
  const { subtle } = browserCrypto()
  const key = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, key, 256)
  return toHex(new Uint8Array(bits))
}

interface LegacyAccount {
  id: string
  createdAt: string
  passwordHash: string
  passwordSalt: string
}

function readLegacyAccount(email: string): LegacyAccount | null {
  const raw = storage(() => window.localStorage.getItem(LEGACY_ACCOUNT_PREFIX + email))
  if (raw === null) return null
  try {
    const account: unknown = JSON.parse(raw)
    if (!record(account) || account.email !== email || typeof account.id !== 'string' || !account.id ||
      typeof account.createdAt !== 'string' || typeof account.passwordSalt !== 'string' ||
      !/^[a-f0-9]{32}$/.test(account.passwordSalt) || typeof account.passwordHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(account.passwordHash)) return null
    return {
      id: account.id, createdAt: account.createdAt,
      passwordSalt: account.passwordSalt, passwordHash: account.passwordHash,
    }
  } catch {
    return null
  }
}

async function passwordMatches(password: string, account: Pick<LegacyAccount, 'passwordSalt' | 'passwordHash'>) {
  const salt = Uint8Array.from(account.passwordSalt.match(/../g) ?? [], byte => parseInt(byte, 16))
  const candidate = await hashPassword(password, salt)
  let difference = 0
  for (let index = 0; index < candidate.length; index++) {
    difference |= candidate.charCodeAt(index) ^ account.passwordHash.charCodeAt(index)
  }
  return difference === 0
}

function checkRegistration(input: Registration) {
  const email = normalizeEmail(input.email)
  if (!input.fullName.trim()) throw new Error('Enter your full name.')
  if (!validEmail(email)) throw new Error('Enter a valid company email address.')
  if (input.password.length < 8 || !/[A-Z]/.test(input.password) || !/[a-z]/.test(input.password) ||
    !/\d/.test(input.password) || !/[\p{P}\p{S}]/u.test(input.password)) {
    throw new Error('Use at least 8 characters with uppercase, lowercase, a number and a special character.')
  }
  return email
}

async function createUser(input: Registration, email: string, role: Role, status: AccountStatus): Promise<User> {
  const legacy = readLegacyAccount(email)
  if (legacy) {
    if (!(await passwordMatches(input.password, legacy))) {
      throw new Error('This email has an earlier local account. Enter its original password to continue.')
    }
    return { ...legacy, companyId: '', fullName: input.fullName.trim(), email, role, status, revision: 0 }
  }
  const crypto = browserCrypto()
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return {
    id: crypto.randomUUID(), companyId: '', fullName: input.fullName.trim(), email, role, status,
    passwordHash: await hashPassword(input.password, salt), passwordSalt: toHex(salt),
    revision: 0, createdAt: new Date().toISOString(),
  }
}

export async function registerCompany(input: Registration & { name: string; domain: string }) {
  const name = input.name.trim()
  const domainInput = normalizeEmail(input.domain)
  const domain = validEmail(domainInput) ? domainInput.split('@')[1] : domainInput
  if (!name) throw new Error('Enter a company name.')
  if (!validDomain(domain)) throw new Error('Enter a valid company domain, such as example.com.')
  if (PUBLIC_DOMAINS.has(domain)) throw new Error('Use a company domain. Public email domains are unavailable for company registration.')
  const email = checkRegistration(input)
  if (email.split('@')[1] !== domain) throw new Error('The admin email must use the company domain exactly.')
  const owner = await createUser(input, email, 'owner', 'active')
  const id = browserCrypto().randomUUID()
  await updateStore(store => {
    if (store.companies.some(company => company.domain === domain)) {
      throw new Error('This company is already registered. Please join your existing company.')
    }
    if (store.users.some(user => user.email === email)) throw new Error(DUPLICATE_EMAIL)
    store.companies.push({ id, name, domain, ownerId: owner.id, createdAt: owner.createdAt, status: 'active' })
    store.users.push({ ...owner, companyId: id })
  })
}

export async function joinCompany(input: Registration) {
  const email = checkRegistration(input)
  if (!companyForEmail(readStore(), email)) throw new CompanyNotFoundError()
  const employee = await createUser(input, email, 'employee', 'pending')
  await updateStore(store => {
    const company = companyForEmail(store, email)
    if (!company) throw new CompanyNotFoundError()
    if (store.users.some(user => user.email === email)) throw new Error(DUPLICATE_EMAIL)
    store.users.push({ ...employee, companyId: company.id })
  })
}

function findAccount(store: Store, email: string) {
  const company = companyForEmail(store, email)
  if (!company) throw new CompanyNotFoundError()
  const user = store.users.find(candidate => candidate.email === email && candidate.companyId === company.id)
  if (!user) throw new Error('No account found with this email. Please sign up first.')
  return user
}

export function checkLoginEmail(input: string) {
  const email = normalizeEmail(input)
  if (!validEmail(email)) throw new Error('Enter a valid company email address.')
  const store = readStore()
  if (readLegacyAccount(email) && !store.users.some(user => user.email === email)) {
    const instruction = companyForEmail(store, email)
      ? 'Choose Join an Existing Company and use your original password. An administrator must approve your membership.'
      : 'Your company must be registered in this browser first. If you manage it, choose Register a Company and use your original password.'
    const message = 'Your earlier local account was found. ' + instruction
    if (!companyForEmail(store, email)) throw new CompanyNotFoundError(message)
    throw new Error(message)
  }
  findAccount(store, email)
  return email
}

export async function login(input: string, password: string, remember = false) {
  const email = normalizeEmail(input)
  if (!email || !password) throw new Error('Email and password are required.')
  const account = findAccount(readStore(), email)
  if (!(await passwordMatches(password, account))) throw new Error('Incorrect password. Please try again.')

  const store = readStore()
  const current = findAccount(store, email)
  if (current.status === 'pending') throw new Error('Your join request is pending company approval.')
  if (current.status === 'rejected') throw new Error('Your join request was rejected. Contact your company administrator.')
  if (current.status === 'suspended') throw new Error('Your account is suspended. Contact your company administrator.')
  if (current.id !== account.id || current.revision !== account.revision) throw new Error('Your account changed. Please sign in again.')

  const expiresAt = Date.now() + (remember ? 7 * 24 : 12) * 60 * 60 * 1000
  storage(() => {
    const target = remember ? window.localStorage : window.sessionStorage
    const alternate = remember ? window.sessionStorage : window.localStorage
    alternate.removeItem(SESSION_KEY)
    target.setItem(SESSION_KEY, JSON.stringify({ id: current.id, revision: current.revision, expiresAt }))
  })
  return restoreSession()
}

export function canManageCompany(user: PublicUser) {
  return user.status === 'active' && (user.role === 'owner' || user.role === 'admin')
}

function readWorkspace(store: Store): Workspace | null {
  for (const name of ['sessionStorage', 'localStorage'] as const) {
    try {
      const target = window[name]
      const raw = target.getItem(SESSION_KEY)
      if (raw === null) continue
      const session: unknown = JSON.parse(raw)
      if (record(session) && typeof session.expiresAt === 'number' && session.expiresAt > Date.now()) {
        const account = store.users.find(user => user.id === session.id)
        const company = store.companies.find(item => item.id === account?.companyId)
        if (account?.status === 'active' && account.revision === session.revision && company) {
          return {
            user: publicUser(account), company, expiresAt: session.expiresAt,
            members: canManageCompany(account) ? store.users.filter(user => user.companyId === company.id).map(publicUser) : [],
          }
        }
      }
      target.removeItem(SESSION_KEY)
    } catch {
      // A malformed or unavailable session is treated as signed out.
    }
  }
  return null
}

export function restoreSession() {
  if (typeof window === 'undefined') return null
  try {
    return readWorkspace(readStore())
  } catch {
    return null
  }
}

export function logout() {
  storage(() => {
    window.sessionStorage.removeItem(SESSION_KEY)
    window.localStorage.removeItem(SESSION_KEY)
  })
}

const statusChanges = {
  approve: { from: 'pending', to: 'active' },
  reject: { from: 'pending', to: 'rejected' },
  suspend: { from: 'active', to: 'suspended' },
  reactivate: { from: 'suspended', to: 'active' },
} as const

function requireManager(store: Store) {
  const workspace = readWorkspace(store)
  if (!workspace || !canManageCompany(workspace.user)) throw new Error('Company management access is required.')
  return workspace
}

export function changeMember(userId: string, action: MemberAction) {
  return updateStore(store => {
    const { user, company } = requireManager(store)
    const member = store.users.find(person => person.id === userId && person.companyId === company.id)
    if (!member || member.role === 'owner' || (user.role === 'admin' && member.role !== 'employee')) {
      throw new Error('You cannot manage this account.')
    }
    if (action === 'promote' || action === 'demote') {
      const expected = action === 'promote' ? 'employee' : 'admin'
      if (user.role !== 'owner' || member.role !== expected || member.status !== 'active') {
        throw new Error('Only the company owner can change an active member’s role.')
      }
      member.role = action === 'promote' ? 'admin' : 'employee'
      return
    }
    const change = statusChanges[action]
    if (member.status !== change.from) throw new Error('This account status has already changed.')
    member.status = change.to
    if (action === 'suspend') member.revision += 1
  })
}

export function updateCompanyName(name: string) {
  const normalized = name.trim()
  if (!normalized) throw new Error('Enter a company name.')
  return updateStore(store => {
    requireManager(store).company.name = normalized
  })
}
