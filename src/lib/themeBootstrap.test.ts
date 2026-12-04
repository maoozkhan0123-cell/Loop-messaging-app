import { afterEach, describe, expect, it, vi } from 'vitest'
import { THEME_BOOTSTRAP } from './themeBootstrap'

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals() })
describe('initial theme before hydration', () => {
  it.each([
    ['dark', false, 'dark'], ['light', true, 'light'],
    ['system', true, 'dark'], ['system', false, 'light'],
    ['invalid', true, 'dark'],
  ])('restores %s with system dark=%s as %s', (theme, systemDark, expected) => {
    localStorage.setItem('bysync.preferences.v2', JSON.stringify({ theme }))
    vi.stubGlobal('matchMedia', () => ({ matches: systemDark }))
    new Function(THEME_BOOTSTRAP)()
    expect(document.documentElement.dataset.theme).toBe(expected)
    expect(document.documentElement.style.colorScheme).toBe(expected)
  })
  it('uses the system theme when storage is malformed', () => {
    localStorage.setItem('bysync.preferences.v2', '{broken')
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    new Function(THEME_BOOTSTRAP)()
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
