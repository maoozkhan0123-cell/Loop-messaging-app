import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { resolveAppUrl } = require('../../desktop/app-url.cjs') as {
  resolveAppUrl: (env?: Record<string, string>, config?: { appUrl: string }) => string
}

describe('desktop hosting configuration', () => {
  it('uses the packaged destination and keeps environment overrides compatible', () => {
    const config = { appUrl: 'https://chat.example.com' }
    expect(resolveAppUrl({}, config)).toBe('https://chat.example.com/')
    expect(resolveAppUrl({ LOOP_APP_URL: 'https://staging.example.com' }, config)).toBe('https://staging.example.com/')
    expect(resolveAppUrl({ BYSYNC_APP_URL: 'http://localhost:3000' }, config)).toBe('http://localhost:3000/')
    expect(resolveAppUrl({ BYSYNC_APP_URL: 'http://localhost:3000', LOOP_APP_URL: 'https://staging.example.com' }, config)).toBe('https://staging.example.com/')
  })

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'http://chat.example.com', 'https://user:password@chat.example.com'])('rejects unsafe destination %s', (appUrl) => {
    expect(() => resolveAppUrl({}, { appUrl })).toThrow()
  })

  it('ships both configuration files in the desktop installer', () => {
    const manifest = require('../../desktop/package.json')
    expect(manifest.build.files).toEqual(expect.arrayContaining(['app-url.cjs', 'app-config.json']))
    expect(resolveAppUrl({})).toBe('https://loop-messaging-app-silk.vercel.app/')
  })
})
