import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { updateSession } from '@/lib/supabase/middleware'
import { proxy } from './proxy'

vi.mock('@/lib/supabase/middleware', () => ({ updateSession: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

it.each(['/', '/login', '/signup', '/dashboard', '/company', '/company/manage'])('allows %s without invoking Supabase session middleware', async path => {
  const response = await proxy(new NextRequest('http://localhost:3000' + path))
  expect(response.headers.get('x-middleware-next')).toBe('1')
  expect(updateSession).not.toHaveBeenCalled()
})

it('retains server-side workspace protection for connected routes', async () => {
  const request = new NextRequest('http://localhost:3000/projects')
  const response = NextResponse.redirect('http://localhost:3000/login')
  vi.mocked(updateSession).mockResolvedValue(response)
  await expect(proxy(request)).resolves.toBe(response)
  expect(updateSession).toHaveBeenCalledWith(request)
})
