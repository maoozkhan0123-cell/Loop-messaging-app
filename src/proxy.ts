import { NextResponse, type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

const localAuthPaths = new Set(['/', '/dashboard', '/login', '/signup', '/company', '/company/manage'])

export async function proxy(request: NextRequest) {
  if (localAuthPaths.has(request.nextUrl.pathname)) return NextResponse.next()
  return updateSession(request)
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|fonts/bytechsol/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
