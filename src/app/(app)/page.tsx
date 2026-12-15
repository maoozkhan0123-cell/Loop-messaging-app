import { redirect } from 'next/navigation'
import { isCEORole } from '@/lib/auth/ceo'
import { getWorkspaceUser } from '@/lib/auth/workspaceSession'

export default async function HomePage() {
  const user = await getWorkspaceUser()
  redirect(isCEORole(user?.app_metadata?.role) ? '/ceo/dashboard' : '/dashboard')
}
