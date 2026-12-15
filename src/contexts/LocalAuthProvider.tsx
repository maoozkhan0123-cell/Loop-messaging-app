'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import * as localAuth from '@/lib/auth/localAuth'

interface AuthContextValue {
  workspace: localAuth.Workspace | null
  isLoading: boolean
  refresh: () => void
  login: (email: string, password: string, rememberMe?: boolean) => Promise<void>
  logout: () => void
}

const LocalAuthContext = createContext<AuthContextValue | null>(null)

export function LocalAuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [workspace, setWorkspace] = useState<localAuth.Workspace | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const refresh = useCallback(() => setWorkspace(localAuth.restoreSession()), [])
  const expiresAt = workspace?.expiresAt

  useEffect(() => {
    refresh()
    setIsLoading(false)
    window.addEventListener('storage', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])

  useEffect(() => {
    if (expiresAt === undefined) return
    const timer = window.setTimeout(refresh, Math.min(2_147_483_647, Math.max(0, expiresAt - Date.now())))
    return () => window.clearTimeout(timer)
  }, [expiresAt, refresh])

  const login = useCallback(async (email: string, password: string, rememberMe?: boolean) => {
    setWorkspace(await localAuth.login(email, password, rememberMe))
  }, [])

  const logout = useCallback(() => {
    localAuth.logout()
    setWorkspace(null)
    router.replace('/login')
  }, [router])

  return (
    <LocalAuthContext.Provider value={{ workspace, isLoading, refresh, login, logout }}>
      {children}
    </LocalAuthContext.Provider>
  )
}

export function useLocalAuth() {
  const auth = useContext(LocalAuthContext)
  if (!auth) throw new Error('useLocalAuth requires LocalAuthProvider')
  return auth
}
