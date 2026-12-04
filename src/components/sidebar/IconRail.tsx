'use client'

import { useState, useRef, useEffect } from 'react'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import { Home, MessagesSquare, Files, Smile, X, Camera, Loader2, Bell, BellOff, Kanban, Lightbulb, UsersRound, Settings, CalendarDays } from 'lucide-react'
import * as Popover from '@radix-ui/react-popover'
import { Avatar } from '@/components/ui/Avatar'
import { useProfile, useUpdateProfile } from '@/hooks/useProfile'
import { useNotifications } from '@/hooks/useNotifications'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { useMobileNav } from '@/components/AppShell'
import { useToast } from '@/components/ui/Toaster'
import { PreferencesModal } from '@/components/PreferencesModal'
import { usePreferences } from '@/hooks/usePreferences'
import { resolvePresenceStatus } from '@/lib/presence'
import { useChannels } from '@/hooks/useChannels'

interface IconRailProps {
  onOpenSidebar: () => void
  onCloseSidebar: () => void
  /** Slightly narrower rail for the mobile drawer. */
  compact?: boolean
  /** Match the connected tab to the workspace sidebar when it is visible. */
  joinsSidebar?: boolean
}

const RAIL_BG = '#171936'

export function IconRail({ onOpenSidebar, onCloseSidebar, compact = false, joinsSidebar = false }: IconRailProps) {
  const pathname = usePathname()
  const router = useRouter()
  const { closeMobileMenu } = useMobileNav()
  const { data: profile } = useProfile()
  const { data: channels } = useChannels()
  const unreadMessages = (channels ?? []).reduce((total, channel) => total + Math.max(0, channel.unread_count ?? 0), 0)
  const updateProfile = useUpdateProfile()
  const { toast } = useToast()
  const { preferences, setPreference } = usePreferences()
  const supabase = createClient()
  const [menuOpen, setMenuOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { enabled: notifEnabled, permission: notifPermission, toggle: toggleNotif } = useNotifications()

  useEffect(() => {
    const openPreferences = () => setPreferencesOpen(true)
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault()
        setPreferencesOpen(true)
      }
    }
    window.addEventListener('bysync:open-preferences', openPreferences)
    window.addEventListener('keydown', handleShortcut)
    return () => {
      window.removeEventListener('bysync:open-preferences', openPreferences)
      window.removeEventListener('keydown', handleShortcut)
    }
  }, [])

  const isHome = pathname === '/' || pathname === '/dashboard'
  const isMessages = pathname === '/messages' || pathname.startsWith('/dm/') || pathname.startsWith('/channel/')
  const panelBackground = pathname === '/files' || isMessages ? 'var(--surface)' : 'var(--app-bg)'

  const statusColor =
    profile?.status === 'online' ? '#36D7AE'
    : profile?.status === 'away' ? '#F59E0B'
    : '#6B7280'

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }

  const handleStatusToggle = () => {
    const newStatus = preferences.availability === 'away' ? 'online' : 'away'
    setPreference('availability', newStatus)
    updateProfile.mutate({ status: resolvePresenceStatus(newStatus, preferences.onlineStatus, document.hidden) })
  }

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !profile) return
    if (!file.type.startsWith('image/')) { toast({ title: 'Choose an image file', description: 'PNG, JPG or WebP work best.', type: 'error' }); return }
    if (file.size > 5 * 1024 * 1024) { toast({ title: 'Image is too large', description: 'Choose an image under 5 MB.', type: 'error' }); return }

    setUploading(true)
    try {
      const ext = file.name.split('.').pop() ?? 'jpg'
      const path = `${profile.id}/avatar.${ext}`

      const { error: upErr } = await supabase.storage
        .from('avatars')
        .upload(path, file, { upsert: true, contentType: file.type })

      if (upErr) throw upErr

      const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(path)
      // Bust the cache
      const busted = `${publicUrl}?t=${Date.now()}`
      await updateProfile.mutateAsync({ avatar_url: busted })
    } catch {
      toast({ title: 'Photo upload failed', description: 'Please try again in a moment.', type: 'error' })
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  return (
    <aside
      className="relative z-20 flex shrink-0 flex-col items-center"
      style={{ width: compact ? 70 : 80, background: RAIL_BG, height: '100%', paddingBottom: 12, '--rail-tab': joinsSidebar ? '#20234A' : panelBackground, '--rail-active-fg': joinsSidebar ? '#ffffff' : 'var(--foreground)', '--rail-active-icon': joinsSidebar ? '#ffffff' : 'var(--link)' } as React.CSSProperties}
    >
      {/* Workspace logo */}
        <button
          type="button"
          onClick={() => { onCloseSidebar(); closeMobileMenu(); router.push('/dashboard') }}
          aria-label="Loop home"
          className="mt-2 mb-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-colors hover:bg-white/10"
        >
          <Image src="/loop-mark.svg" alt="Loop" width={48} height={29} priority className="h-auto w-12 shrink-0" />
        </button>

      {/* Nav items */}
      <div
        className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto py-2 [scrollbar-width:none]"
      >
        <RailBtn icon={Home} label="Home" isActive={isHome} onClick={() => { onCloseSidebar(); closeMobileMenu(); router.push('/dashboard') }} />
        <RailBtn icon={MessagesSquare} label="Messages" unreadCount={unreadMessages} isActive={isMessages} onClick={() => { onOpenSidebar(); router.push('/messages') }} />
        <RailBtn icon={UsersRound} label="Team" isActive={pathname === '/people'} onClick={() => { onCloseSidebar(); closeMobileMenu(); router.push('/people') }} />
        <RailBtn icon={Files} label="Files" isActive={pathname === '/files'} onClick={() => { onCloseSidebar(); closeMobileMenu(); router.push('/files') }} />
        <RailBtn icon={Kanban} label="Projects" isActive={pathname === '/projects'} onClick={() => { onCloseSidebar(); closeMobileMenu(); router.push('/projects') }} />
        <RailBtn icon={CalendarDays} label="Calendar" isActive={pathname === '/calendar'} onClick={() => { onCloseSidebar(); closeMobileMenu(); router.push('/calendar') }} />
        <RailBtn icon={Lightbulb} label="Ideas" isActive={pathname === '/ideas'} onClick={() => { onCloseSidebar(); closeMobileMenu(); router.push('/ideas') }} />
        <RailBtn icon={Settings} label="Settings" onClick={() => setPreferencesOpen(true)} />
      </div>

      {/* Avatar upload input (hidden) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAvatarUpload}
      />

      {/* User menu popover */}
      {profile && (
        <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={`Open profile menu for ${profile.display_name}`}
              title={profile.display_name}
              className="mt-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-colors hover:bg-white/10 focus-visible:outline-offset-2"
            >
              <span className="relative block flex-shrink-0" style={{ width: 36, height: 36 }}>
              {uploading ? (
                <div className="w-9 h-9 flex items-center justify-center">
                  <Loader2 size={18} className="animate-spin text-white/60" />
                </div>
              ) : (
                <Avatar src={profile.avatar_url} name={profile.display_name} size={36} status={profile.status} />
              )}
              <span
                style={{
                  position: 'absolute', bottom: -2, right: -2,
                  width: 12, height: 12, borderRadius: '50%',
                  background: statusColor, border: `2px solid ${RAIL_BG}`,
                  display: profile.status === 'offline' || !profile.status ? 'none' : 'block'
                }}
              />
              </span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="right"
              align="end"
              sideOffset={15}
              className="z-50 bg-[var(--surface-muted)] rounded-xl shadow-2xl border border-[var(--ui-border)] w-72 overflow-hidden outline-none"
              style={{ paddingBottom: 4 }}
            >
              {/* Top info section */}
              <div className="bg-[var(--surface)] px-4 py-3 flex gap-3 items-start">
                {/* Avatar with upload overlay */}
                <div className="relative flex-shrink-0 group/avatar">
                  <Avatar src={profile.avatar_url} name={profile.display_name} size={40} square status={profile.status} />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute inset-0 rounded flex items-center justify-center bg-black/50 opacity-0 group-hover/avatar:opacity-100 transition-opacity"
                    title="Change photo"
                  >
                    <Camera size={14} className="text-white" />
                  </button>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[var(--foreground)] text-[15px] truncate leading-tight">
                    {profile.display_name}
                  </div>
                  {profile.email && <div className="mt-0.5 truncate text-[11px] text-[var(--muted-foreground)]">{profile.email}</div>}
                  <div className="flex items-center gap-1.5 text-[13px] text-[var(--muted-foreground)] mt-0.5">
                    <span className="w-2 h-2 rounded-full" style={{ background: statusColor }} />
                    <span className="capitalize">{profile.status === 'away' ? 'Away' : 'Active'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[11px] text-[#289ED8] hover:underline mt-0.5"
                  >
                    {uploading ? 'Uploading…' : 'Change photo'}
                  </button>
                </div>
              </div>

              <div className="px-4 py-2 bg-[var(--surface)]">
                <button type="button" onClick={handleStatusToggle} className="w-full flex items-center gap-2 border border-[#9CA3AF] rounded-md px-3 h-9 text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)] transition-colors text-[13px]">
                  <Smile size={16} />
                  Update your status
                </button>
              </div>
              <div className="bg-[var(--surface)] pb-2 px-1">
                <MenuItem onClick={handleStatusToggle} label={<span>Set yourself as <span className="font-bold">{preferences.availability === 'away' ? 'active' : 'away'}</span></span>} />
                {/* Notifications toggle row */}
                <button
                  type="button"
                  onClick={toggleNotif}
                  className="w-full flex items-center justify-between px-3 h-9 rounded text-[13px] text-[var(--foreground)] hover:bg-[#289ED8] hover:text-white group transition-none"
                >
                  <div className="flex items-center gap-2">
                    {notifEnabled
                      ? <Bell size={14} className="text-[#289ED8] group-hover:text-white" />
                      : <BellOff size={14} className="text-[var(--muted-foreground)] group-hover:text-white" />
                    }
                    <span>Notifications</span>
                  </div>
                  <div className={cn(
                    'relative w-9 h-5 rounded-full transition-colors flex-shrink-0',
                    notifEnabled ? 'bg-[#289ED8] group-hover:bg-white/30' : 'bg-[#D1D5DB] group-hover:bg-white/30'
                  )}>
                    <span className={cn(
                      'absolute top-0.5 w-4 h-4 bg-[var(--surface)] rounded-full shadow transition-all',
                      notifEnabled ? 'left-[18px]' : 'left-0.5'
                    )} />
                  </div>
                </button>
                {notifPermission === 'denied' && (
                  <p className="text-[10px] text-red-400 px-3 pb-1">Blocked in browser — check site settings</p>
                )}
              </div>

              <div className="h-px bg-[var(--ui-border)] my-1" />

              <div className="px-1 py-1">
                <MenuItem onClick={() => { setMenuOpen(false); router.push('/profile') }} label="Profile" />
                <MenuItem onClick={() => { setMenuOpen(false); setPreferencesOpen(true) }} label="Preferences" />
                <MenuItem onClick={() => { setMenuOpen(false); window.dispatchEvent(new Event('open-search')) }} label="Keyboard shortcuts & commands" rightLabel="Ctrl K" />
              </div>

              <div className="h-px bg-[var(--ui-border)] my-1" />

              <div className="px-1 py-1">
                <MenuItem onClick={handleSignOut} label="Sign out" />
              </div>

              <button
                onClick={() => setMenuOpen(false)}
                className="absolute top-2 right-2 p-1 rounded hover:bg-[var(--surface-muted)] text-[var(--muted-foreground)]"
              >
                <X size={16} />
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
      <PreferencesModal open={preferencesOpen} onOpenChange={setPreferencesOpen} />
    </aside>
  )
}

function MenuItem({ onClick, label, rightLabel, icon }: { onClick: () => void; label: React.ReactNode; rightLabel?: string; icon?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center justify-between px-3 h-7 rounded text-[13px] text-[var(--foreground)] hover:bg-[#289ED8] hover:text-white group transition-none"
    >
      <div className="flex items-center gap-2">
        {icon && <span className="rotate-45 block">🚀</span>}
        {label}
      </div>
      {rightLabel && <span className="text-[var(--muted-foreground)] group-hover:text-white/80">{rightLabel}</span>}
    </button>
  )
}

type RailBtnProps = {
  icon: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>
  label: string
  isActive?: boolean
  onClick?: () => void
  unreadCount?: number
}

function RailBtn({ icon: Icon, label, isActive, onClick, unreadCount = 0 }: RailBtnProps) {
  const unreadLabel = unreadCount > 0 ? `${label}, ${unreadCount} unread ${unreadCount === 1 ? 'message' : 'messages'}` : label
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isActive ? 'page' : undefined}
      aria-label={unreadLabel}
      title={unreadLabel}
      className={cn('group relative flex min-h-[66px] shrink-0 flex-col items-center justify-center gap-1 px-1 py-1 focus-visible:outline-offset-[-3px]', isActive ? 'ml-2 w-[calc(100%_-_8px)] rounded-l-2xl bg-[var(--rail-tab)] text-[var(--rail-active-fg)]' : 'w-full rounded-lg text-white')}
    >
      {isActive && <>
        <span aria-hidden="true" className="pointer-events-none absolute -top-4 right-0 h-4 w-4" style={{ background: 'radial-gradient(circle at 0 0, transparent calc(1rem - 0.5px), var(--rail-tab) 1rem)' }} />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-4 right-0 h-4 w-4" style={{ background: 'radial-gradient(circle at 0 100%, transparent calc(1rem - 0.5px), var(--rail-tab) 1rem)' }} />
      </>}
      <span className={cn('relative flex h-10 w-11 items-center justify-center rounded-xl transition-colors', !isActive && 'group-hover:bg-white/10')}>
        {isActive && label === 'Home' ? (
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="text-[var(--rail-active-icon)]">
            <path fill="currentColor" fillRule="evenodd" d="M11.1 3.55a1.5 1.5 0 0 1 1.8 0l7 5.25a1.1 1.1 0 0 1-.66 1.98H18.5v7.47A1.75 1.75 0 0 1 16.75 20H7.25a1.75 1.75 0 0 1-1.75-1.75v-7.47h-.74A1.1 1.1 0 0 1 4.1 8.8l7-5.25ZM10 12v4h4v-4h-4Z" clipRule="evenodd" />
          </svg>
        ) : <Icon size={24} strokeWidth={1.8} className={cn('transition-colors', isActive ? 'text-[var(--rail-active-icon)]' : 'text-white/85 group-hover:text-white')} />}
        {unreadCount > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold leading-none text-white ring-2 ring-[#171936]">{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </span>
      <span className={cn('max-w-full truncate text-[11px] leading-4', isActive ? 'font-bold text-[var(--rail-active-fg)]' : 'font-semibold text-white/85 group-hover:text-white')}>{label}</span>
    </button>
  )
}
