import { DashboardAccess } from '@/components/auth/DashboardAccess'
import { ConnectedWorkspace } from '@/components/ConnectedWorkspace'
import { getWorkspaceUser } from '@/lib/auth/workspaceSession'
import WorkspaceDashboard from './WorkspaceDashboard'

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const management = (await searchParams).tab === 'company-management'
  const workspaceUser = await getWorkspaceUser()
  return (
    <DashboardAccess management={management}>
      {workspaceUser && <ConnectedWorkspace><WorkspaceDashboard /></ConnectedWorkspace>}
    </DashboardAccess>
  )
}
