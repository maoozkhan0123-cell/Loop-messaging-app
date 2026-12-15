import { AppShell } from '@/components/AppShell'
import { CommandPalette } from '@/components/CommandPalette'
import { SearchOverlay } from '@/components/search/SearchOverlay'
import { WorkspaceSessionCache } from '@/components/WorkspaceSessionCache'

export function ConnectedWorkspace({ children }: { children: React.ReactNode }) {
  return (
    <>
      <WorkspaceSessionCache />
      <AppShell>{children}</AppShell>
      <CommandPalette />
      <SearchOverlay />
    </>
  )
}
