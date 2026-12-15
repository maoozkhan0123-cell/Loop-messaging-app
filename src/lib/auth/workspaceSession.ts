import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'

export async function getWorkspaceUser() {
  const cookieStore = await cookies()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return null

  try {
    // Supabase SSR can split its session across multiple cookies.
    const cookieName = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`
    if (!cookieStore.has(cookieName) && !cookieStore.has(`${cookieName}.0`)) return null

    const supabase = await createClient()
    const { data, error } = await supabase.auth.getUser()
    return error ? null : data.user
  } catch {
    return null
  }
}
