import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co'
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.placeholder'

  const isApiRoute = request.nextUrl.pathname.startsWith('/api')
  const isSignInPage =
    request.nextUrl.pathname.startsWith('/login') ||
    request.nextUrl.pathname.startsWith('/signup')
  const isPublicAuthPage =
    isSignInPage || request.nextUrl.pathname.startsWith('/set-password')

  // Allow all /api routes to bypass auth page redirects
  if (isApiRoute) {
    return supabaseResponse
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        supabaseResponse = NextResponse.next({
          request,
        })
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        )
      },
    },
  })

  // Verify the signature and expiry using Supabase's cached signing keys.
  // Legacy symmetric tokens still use Supabase's server verification fallback.
  let authenticated = false
  try {
    const { data, error } = await supabase.auth.getClaims()
    authenticated = !error && typeof data?.claims.sub === 'string' && Boolean(data.claims.sub)
  } catch {
    // Invalid/expired refresh token — treat as unauthenticated
  }

  const redirectWithCookies = (destination: string) => {
    const redirectUrl = request.nextUrl.clone()
    redirectUrl.pathname = destination
    const response = NextResponse.redirect(redirectUrl)
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie))
    return response
  }

  if (!authenticated && !isPublicAuthPage) {
    return redirectWithCookies('/login')
  }

  if (authenticated && isSignInPage) {
    return redirectWithCookies('/')
  }

  return supabaseResponse
}
