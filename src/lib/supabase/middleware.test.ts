import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { updateSession } from './middleware'

const mocks = vi.hoisted(() => ({ getClaims: vi.fn(), getUser: vi.fn(), refreshCookie: false, createClient: vi.fn() }))
vi.mock('@supabase/ssr', () => ({ createServerClient: (_url: string, _key: string, options: { cookies: { setAll: (cookies: { name: string; value: string; options: { httpOnly: boolean } }[]) => void } }) => {
  mocks.createClient()
  if (mocks.refreshCookie) options.cookies.setAll([{ name: 'session', value: 'refreshed', options: { httpOnly: true } }])
  return { auth: { getClaims: mocks.getClaims, getUser: mocks.getUser } }
} }))

describe('verified authentication without a user lookup on every navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.refreshCookie = false
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: 'verified-user' } }, error: null })
  })

  it('allows a verified session without an extra getUser network request', async () => {
    const response = await updateSession(new NextRequest('https://app.example/dm/conversation'))
    expect(response.status).toBe(200)
    expect(mocks.getClaims).toHaveBeenCalledOnce()
    expect(mocks.getUser).not.toHaveBeenCalled()
  })

  it.each([{ data: null, error: null }, { data: { claims: { sub: 'untrusted' } }, error: new Error('Invalid signature') }, { data: { claims: {} }, error: null }])('redirects missing or rejected claims to login', async (result) => {
    mocks.getClaims.mockResolvedValue(result)
    const response = await updateSession(new NextRequest('https://app.example/dm/conversation'))
    expect(response.headers.get('location')).toBe('https://app.example/login')
  })

  it('treats failed token refresh as unauthenticated', async () => {
    mocks.getClaims.mockRejectedValue(new Error('Expired refresh token'))
    const response = await updateSession(new NextRequest('https://app.example/messages'))
    expect(response.headers.get('location')).toBe('https://app.example/login')
  })

  it('keeps refreshed cookies when redirecting a signed-in user away from login', async () => {
    mocks.refreshCookie = true
    const response = await updateSession(new NextRequest('https://app.example/login'))
    expect(response.headers.get('location')).toBe('https://app.example/')
    expect(response.cookies.get('session')?.value).toBe('refreshed')
  })

  it('keeps public login available without a session', async () => {
    mocks.getClaims.mockResolvedValue({ data: null, error: null })
    expect((await updateSession(new NextRequest('https://app.example/login'))).status).toBe(200)
  })

  it('leaves API authentication to the API handler', async () => {
    expect((await updateSession(new NextRequest('https://app.example/api/members'))).status).toBe(200)
    expect(mocks.createClient).not.toHaveBeenCalled()
  })
})
