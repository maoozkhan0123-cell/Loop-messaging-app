'use client'

import { useEffect, useState } from 'react'

const DESKTOP_VERSION = '1.1.0'
const DOWNLOAD_URL = 'https://github.com/maoozkhan0123-cell/Loop-messaging-app/releases/latest/download/Loop-Setup.exe'

type DesktopBridge = { isDesktop?: boolean; getAppVersion?: () => Promise<string> }

export function DesktopUpdateNotice() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const desktopWindow = window as Window & { loopDesktop?: DesktopBridge; bySyncDesktop?: DesktopBridge }
    const desktop = desktopWindow.loopDesktop ?? desktopWindow.bySyncDesktop
    if (!desktop?.isDesktop) return
    let active = true
    async function check() {
      let outdated = true
      try {
        const current = await desktop!.getAppVersion?.()
        if (current && /^\d+\.\d+\.\d+$/.test(current)) {
          const version = current.split('.').map(Number)
          const target = DESKTOP_VERSION.split('.').map(Number)
          const different = version.findIndex((part, index) => part !== target[index])
          outdated = different !== -1 && version[different] < target[different]
        }
      } catch { /* Older shells need the one-time installer. */ }
      if (active) setVisible(outdated)
    }
    void check()
    return () => { active = false }
  }, [])

  if (!visible) return null
  return (
    <aside role="status" aria-label="Desktop update available" className="fixed bottom-4 right-4 z-[250] max-w-sm rounded-xl border border-blue-200 bg-[var(--surface)] p-4 text-sm text-[var(--foreground)] shadow-xl">
      <p className="font-semibold">Update your Loop desktop app</p>
      <p className="mt-1 text-xs text-[var(--secondary-foreground)]">Get the Loop app icon, voice notes, and automatic desktop updates. Install this update once.</p>
      <div className="mt-3 flex items-center gap-3">
        <a href={DOWNLOAD_URL} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-blue-500 px-3 py-2 text-xs font-semibold text-white">Download update</a>
        <button type="button" onClick={() => setVisible(false)} className="text-xs text-[var(--muted-foreground)]">Later</button>
      </div>
    </aside>
  )
}
