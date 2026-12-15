import type { Metadata } from 'next'
import './globals.css'
import { LocalAuthProvider } from '@/contexts/LocalAuthProvider'
import { Providers } from '@/components/Providers'
import { Toaster } from '@/components/ui/Toaster'
import { ConfirmDialogHost } from '@/components/ui/ConfirmDialog'
import { THEME_BOOTSTRAP } from '@/lib/themeBootstrap'

export const metadata: Metadata = {
  title: 'Loop — Team Communication & Work Management',
  description: 'One workspace for team messaging, projects, files, tasks, and ideas',
  applicationName: 'Loop',
  icons: { icon: '/loop-logo.svg' },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} /></head>
      <body suppressHydrationWarning>
        <Providers>
          <LocalAuthProvider><Toaster>{children}</Toaster></LocalAuthProvider>
          {/* In-app confirm dialogs for every page (replaces the browser's confirm popup). */}
          <ConfirmDialogHost />
        </Providers>
      </body>
    </html>
  )
}
