'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Command } from 'cmdk'
import { Hash, Lock, Search, X, Home, Users, Files, Lightbulb, Kanban, Settings, Inbox, CalendarDays, ScanSearch, Plus, MessageSquare } from 'lucide-react'
import { useChannels } from '@/hooks/useChannels'
import type { ChannelWithMember } from '@/types/database'
import { Avatar } from '@/components/ui/Avatar'
import * as Dialog from '@radix-ui/react-dialog'

export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const router = useRouter()
  const { data: channels } = useChannels()

  // Listen for Ctrl+K / Cmd+K
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        const target = e.target as HTMLElement | null
        if (target?.matches('input, textarea, [contenteditable="true"]')) return
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [])

  // Listen for custom event from sidebar
  useEffect(() => {
    const handler = () => setOpen(true)
    window.addEventListener('open-search', handler)
    return () => window.removeEventListener('open-search', handler)
  }, [])

  const publicChannels = channels?.filter((c) => c.type === 'public' || c.type === 'private') ?? []
  const dmChannels = channels?.filter((c) => c.type === 'dm' || c.type === 'group_dm') ?? []

  const filteredPublic = query
    ? publicChannels.filter((c) => c.name?.toLowerCase().includes(query.toLowerCase()))
    : publicChannels.slice(0, 8)

  const filteredDMs = query
    ? dmChannels.filter((c) => {
        const other = c.other_member as { display_name: string } | undefined
        return (other?.display_name ?? c.name)?.toLowerCase().includes(query.toLowerCase())
      })
    : dmChannels.slice(0, 5)

  const navigate = (channel: ChannelWithMember) => {
    const isDM = channel.type === 'dm' || channel.type === 'group_dm'
    router.push(isDM ? `/dm/${channel.id}` : `/channel/${channel.id}`)
    setOpen(false)
    setQuery('')
  }

  const navigateTo = (href: string) => {
    router.push(href)
    setOpen(false)
    setQuery('')
  }

  const actions = [
    { label: 'Home', href: '/dashboard', icon: Home },
    { label: 'Messages', href: '/messages', icon: MessageSquare },
    { label: 'Inbox', href: '/inbox', icon: Inbox },
    { label: 'Calendar', href: '/calendar', icon: CalendarDays },
    { label: 'Team directory', href: '/people', icon: Users },
    { label: 'Files', href: '/files', icon: Files },
    { label: 'Projects', href: '/projects', icon: Kanban },
    { label: 'Ideas', href: '/ideas', icon: Lightbulb },
    { label: 'Create a task', href: '/projects?newTask=1', icon: Plus },
  ].filter((action) => !query || action.label.toLowerCase().includes(query.toLowerCase()))
  const showPreferences = !query || 'preferences settings'.includes(query.toLowerCase())
  const showSearch = !query || 'search workspace messages'.includes(query.toLowerCase())

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-[12%] left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2">
          <Dialog.Title className="sr-only">Quick navigation</Dialog.Title>
          <Dialog.Description className="sr-only">Find a page, conversation or workspace command.</Dialog.Description>
          <Command
            className="w-full bg-[var(--surface)] rounded-xl shadow-2xl border border-[var(--ui-border)] overflow-hidden"
            shouldFilter={false}
          >
            <div className="flex items-center gap-2 px-4 border-b border-[var(--ui-border)]">
              <Search size={16} className="text-[var(--muted-foreground)] flex-shrink-0" />
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder="Jump to a channel or DM..."
                className="flex-1 py-3.5 text-sm focus:outline-none placeholder-[#9CA3AF]"
              />
              {query && (
                <button onClick={() => setQuery('')} className="text-[var(--muted-foreground)] hover:text-[var(--muted-foreground)]">
                  <X size={14} />
                </button>
              )}
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-[var(--surface-muted)] border border-[var(--ui-border)] rounded text-[var(--muted-foreground)]">
                ESC
              </kbd>
            </div>

            <Command.List className="max-h-80 overflow-y-auto py-1">
              <Command.Empty className="py-8 text-center text-sm text-[var(--muted-foreground)]">
                No results for &quot;{query}&quot;
              </Command.Empty>

              {(actions.length > 0 || showPreferences || showSearch) && (
                <Command.Group heading={<span className="px-4 py-1.5 text-[11px] font-semibold text-[var(--muted-foreground)] uppercase tracking-wider block">Navigate</span>}>
                  {actions.map(({ label, href, icon: Icon }) => (
                    <Command.Item key={href} value={label} onSelect={() => navigateTo(href)} className="flex items-center gap-3 px-4 py-2 text-sm cursor-pointer data-[selected]:bg-[var(--primary-soft)]">
                      <Icon size={15} className="text-[var(--muted-foreground)]" /><span>{label}</span>
                    </Command.Item>
                  ))}
                  {showPreferences && (
                    <Command.Item value="Preferences settings" onSelect={() => { setOpen(false); window.dispatchEvent(new Event('bysync:open-preferences')) }} className="flex items-center gap-3 px-4 py-2 text-sm cursor-pointer data-[selected]:bg-[var(--primary-soft)]">
                      <Settings size={15} className="text-[var(--muted-foreground)]" /><span>Open Preferences</span><kbd className="ml-auto text-[10px] text-[var(--muted-foreground)]">Ctrl ,</kbd>
                    </Command.Item>
                  )}
                  {showSearch && (
                    <Command.Item value="Search workspace messages" onSelect={() => { setOpen(false); window.dispatchEvent(new Event('open-global-search')) }} className="flex items-center gap-3 px-4 py-2 text-sm cursor-pointer data-[selected]:bg-[var(--primary-soft)]">
                      <ScanSearch size={15} className="text-[var(--muted-foreground)]"/><span>Search messages</span><kbd className="ml-auto text-[10px] text-[var(--muted-foreground)]">Ctrl F</kbd>
                    </Command.Item>
                  )}
                </Command.Group>
              )}

              {filteredPublic.length > 0 && (
                <Command.Group
                  heading={
                    <span className="px-4 py-1.5 text-[11px] font-semibold text-[var(--muted-foreground)] uppercase tracking-wider block">
                      Channels
                    </span>
                  }
                >
                  {filteredPublic.map((channel) => (
                    <Command.Item
                      key={channel.id}
                      value={channel.id}
                      onSelect={() => navigate(channel)}
                      className="flex items-center gap-3 px-4 py-2 text-sm cursor-pointer hover:bg-[var(--surface-muted)] data-[selected]:bg-[var(--primary-soft)] transition-colors"
                    >
                      {channel.type === 'private' ? (
                        <Lock size={14} className="text-[var(--muted-foreground)] flex-shrink-0" />
                      ) : (
                        <Hash size={14} className="text-[var(--muted-foreground)] flex-shrink-0" />
                      )}
                      <span className="font-medium text-[var(--foreground)]">{channel.name}</span>
                      {channel.topic && (
                        <span className="text-[var(--muted-foreground)] truncate text-xs ml-1">{channel.topic}</span>
                      )}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {filteredDMs.length > 0 && (
                <Command.Group
                  heading={
                    <span className="px-4 py-1.5 text-[11px] font-semibold text-[var(--muted-foreground)] uppercase tracking-wider block">
                      Direct Messages
                    </span>
                  }
                >
                  {filteredDMs.map((channel) => {
                    const other = channel.other_member as { display_name: string; avatar_url: string | null; status?: 'online' | 'away' | 'offline' } | undefined
                    return (
                      <Command.Item
                        key={channel.id}
                        value={channel.id}
                        onSelect={() => navigate(channel)}
                        className="flex items-center gap-3 px-4 py-2 text-sm cursor-pointer hover:bg-[var(--surface-muted)] data-[selected]:bg-[var(--primary-soft)] transition-colors"
                      >
                        <Avatar
                          src={other?.avatar_url}
                          name={other?.display_name ?? channel.name ?? 'Group conversation'}
                          size={20}
                          status={other?.status}
                        />
                        <span className="font-medium text-[var(--foreground)]">{other?.display_name ?? channel.name ?? 'Group conversation'}</span>
                      </Command.Item>
                    )
                  })}
                </Command.Group>
              )}
            </Command.List>

            <div className="px-4 py-2 border-t border-[var(--ui-border)] flex items-center gap-3 text-[10px] text-[var(--muted-foreground)]">
              <span><kbd className="font-mono">↑↓</kbd> Navigate</span>
              <span><kbd className="font-mono">↵</kbd> Open</span>
              <span><kbd className="font-mono">Esc</kbd> Close</span>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
