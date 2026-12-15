'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useLocalAuth } from '@/contexts/LocalAuthProvider'
import { AuthCard, AuthLoading } from './AuthForm'
import { CompanyWorkspace } from './CompanyWorkspace'

export function DashboardAccess({ children, management }: { children?: React.ReactNode; management: boolean }) {
  const router = useRouter()
  const { workspace, isLoading } = useLocalAuth()

  useEffect(() => {
    if (!isLoading && !workspace && !children) router.replace('/login')
  }, [children, isLoading, router, workspace])

  if (isLoading) return <AuthCard><AuthLoading /></AuthCard>
  if (workspace) return <CompanyWorkspace management={management} />
  return children || <AuthCard><AuthLoading /></AuthCard>
}
