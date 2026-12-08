function resolveAppUrl(env = process.env, config = require('./app-config.json')) {
  const value = env.LOOP_APP_URL || env.BYSYNC_APP_URL || config.appUrl
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('Desktop app URL must use HTTPS (HTTP is allowed only for localhost development).')
  }
  return url.href
}

module.exports = { resolveAppUrl }
