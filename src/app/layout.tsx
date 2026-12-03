import type { Metadata } from 'next'
import './globals.css'
import { Providers } from '@/components/Providers'
import { Toaster } from '@/components/ui/Toaster'
import { ConfirmDialogHost } from '@/components/ui/ConfirmDialog'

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
    <html lang="en">
      <body suppressHydrationWarning>
        <Providers>
          <Toaster>{children}</Toaster>
          {/* In-app confirm dialogs for every page (replaces the browser's confirm popup). */}
          <ConfirmDialogHost />
        </Providers>
      </body>
    </html>
  )
}
