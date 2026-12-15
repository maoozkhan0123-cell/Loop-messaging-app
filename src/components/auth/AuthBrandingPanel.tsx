import styles from './AuthCard.module.css'

export function AuthBrandingPanel() {
  return (
    <div className={styles.brand}>
      <svg className={styles.waves} viewBox="0 0 450 420" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="bysync-corner-top" x2="1" y2="1">
            <stop stopColor="#65bbf8" />
            <stop offset="1" stopColor="#329dec" />
          </linearGradient>
          <linearGradient id="bysync-corner-bottom" x2="1" y2="1">
            <stop stopColor="#82d0fc" />
            <stop offset="1" stopColor="#2497ea" />
          </linearGradient>
        </defs>
        <path d="M237 0H450V136C384 54 311 15 237 0Z" fill="#bbdff9" opacity=".65" />
        <path d="M281 0H450V97C395 44 337 15 281 0Z" fill="url(#bysync-corner-top)" />
        <path d="M0 308C48 357 111 397 187 420H0Z" fill="#c2e4fb" opacity=".65" />
        <path d="M0 349C49 382 105 407 161 420H0Z" fill="url(#bysync-corner-bottom)" />
      </svg>
      <div>
        <p className={styles.brandTitle}>BySyNC <span>Workspace</span></p>
        <p className={styles.brandCaption}>Team messaging and collaboration for modern workplaces.</p>
      </div>
      <svg className={styles.laptop} viewBox="0 0 520 310" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id="bysync-laptop-screen">
            <stop stopColor="#fff" />
            <stop offset="1" stopColor="#edf5ff" />
          </radialGradient>
          <linearGradient id="bysync-laptop-metal" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#eef1f5" />
            <stop offset=".56" stopColor="#a5adb8" />
            <stop offset="1" stopColor="#687282" />
          </linearGradient>
          <linearGradient id="bysync-laptop-bezel" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#272d35" />
            <stop offset="1" stopColor="#11161c" />
          </linearGradient>
          <radialGradient id="bysync-laptop-shadow">
            <stop stopColor="#1d3658" stopOpacity=".4" />
            <stop offset="1" stopColor="#1d3658" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="260" cy="283" rx="255" ry="18" fill="url(#bysync-laptop-shadow)" />
        <rect x="55" y="15" width="410" height="253" rx="16" fill="url(#bysync-laptop-bezel)" stroke="#727b87" strokeWidth="1.5" />
        <rect x="64" y="25" width="392" height="231" rx="7" fill="url(#bysync-laptop-screen)" />
        <image href="/loop-logo.svg" x="176" y="75" width="168" height="131" style={{ mixBlendMode: 'multiply' }} preserveAspectRatio="xMidYMid meet" />
        <path d="M15 267h490v5c-4 8-24 10-51 10H66c-27 0-47-2-51-10z" fill="url(#bysync-laptop-metal)" />
        <path d="M15 267h490" stroke="#f8fafc" strokeWidth="2" />
        <path d="M226 267h68c0 3-4 5-9 5h-50c-5 0-9-2-9-5z" fill="#8e99a8" />
        <path d="M67 281h386" stroke="#5a6576" strokeOpacity=".65" />
      </svg>
    </div>
  )
}
