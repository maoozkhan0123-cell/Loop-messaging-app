import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DesktopUpdateNotice } from './DesktopUpdateNotice'

const desktopWindow = window as Window & { loopDesktop?: { isDesktop: boolean; getAppVersion?: () => Promise<string> }; bySyncDesktop?: { isDesktop: boolean } }
afterEach(() => { cleanup(); delete desktopWindow.loopDesktop; delete desktopWindow.bySyncDesktop })

describe('desktop update notice', () => {
  it('does not show a desktop installer to web users', () => {
    render(<DesktopUpdateNotice />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
  it('gives legacy BySync users the shared Windows download link', async () => {
    desktopWindow.bySyncDesktop = { isDesktop: true }
    render(<DesktopUpdateNotice />)
    expect(await screen.findByRole('link', { name: 'Download update' })).toHaveAttribute('href', 'https://github.com/maoozkhan0123-cell/Loop-messaging-app/releases/latest/download/Loop-Setup.exe')
  })
  it('shows the one-time update for an older Loop app', async () => {
    desktopWindow.loopDesktop = { isDesktop: true, getAppVersion: async () => '1.0.2' }
    render(<DesktopUpdateNotice />)
    expect(await screen.findByRole('status')).toBeInTheDocument()
  })
  it.each(['1.1.0', '1.2.0', '2.0.0'])('does not offer a reinstall to version %s', async version => {
    desktopWindow.loopDesktop = { isDesktop: true, getAppVersion: async () => version }
    render(<DesktopUpdateNotice />)
    // Flush the asynchronous native bridge response.
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
