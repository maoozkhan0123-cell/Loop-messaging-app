import { Fragment, type ReactNode } from 'react'

// Slack-style message formatting rendered as React elements (never raw HTML).
// Supports **bold**, _italic_ / *italic*, ~~strike~~, `code`, ```code blocks```,
// [links](url), bare URLs, "> " quotes, "- " bullets and "1. " numbered lists, and @Name mentions.

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(~~[^~\n]+~~)|(_[^_\n]+_)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\))|((?:https?:\/\/)[^\s<]+[^\s<.,;:!?)\]'"])|((?<![\w@])@[A-Z][A-Za-z.'-]*(?: [A-Z][A-Za-z.'-]*)?)/g

function safeHref(url: string) {
  return /^(https?:\/\/|mailto:)/i.test(url) ? url : undefined
}

type FormatOptions = { /** The reader's display name: mentions of them are highlighted. */ me?: string }

function renderInline(text: string, key: string, options: FormatOptions = {}): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let index = 0
  for (const match of text.matchAll(INLINE)) {
    const start = match.index ?? 0
    if (start > last) out.push(text.slice(last, start))
    const token = match[0]
    const k = `${key}-${index++}`
    if (match[1]) out.push(<code key={k} className="rounded bg-[var(--surface-muted)] px-1 py-0.5 font-mono text-[12.5px] text-[var(--link)]">{token.slice(1, -1)}</code>)
    else if (match[2]) out.push(<strong key={k} className="font-bold">{renderInline(token.slice(2, -2), k, options)}</strong>)
    else if (match[3]) out.push(<s key={k}>{renderInline(token.slice(2, -2), k, options)}</s>)
    else if (match[4] || match[5]) out.push(<em key={k}>{renderInline(token.slice(1, -1), k, options)}</em>)
    else if (match[8]) {
      const isMe = !!options.me && token.slice(1).toLowerCase() === options.me.toLowerCase()
      out.push(<span key={k} className={isMe ? 'rounded bg-[var(--mention-surface)] px-0.5 font-semibold text-[var(--mention-foreground)]' : 'rounded bg-[var(--primary-soft)] px-0.5 font-semibold text-[var(--link)]'}>{token}</span>)
    }
    else if (match[6]) {
      const [, label, url] = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/) ?? []
      out.push(<a key={k} href={safeHref(url)} target="_blank" rel="noreferrer noopener" className="text-[var(--link)] hover:underline">{label}</a>)
    } else out.push(<a key={k} href={safeHref(token)} target="_blank" rel="noreferrer noopener" className="break-all text-[var(--link)] hover:underline">{token}</a>)
    last = start + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function renderLines(text: string, key: string, options: FormatOptions = {}): ReactNode[] {
  const lines = text.split('\n')
  const out: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const k = `${key}-${i}`
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/)
    if (heading) {
      const size = heading[1].length <= 2 ? 'text-[15px]' : 'text-[14px]'
      out.push(<span key={k} role="heading" aria-level={heading[1].length} className={`mt-1 block font-bold text-[var(--foreground)] ${size}`}>{renderInline(heading[2], k, options)}</span>)
      i++
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push(<hr key={k} className="my-2 border-[var(--ui-border)]" />)
      i++
      continue
    }
    // Markdown table: a "| a | b |" header, a "|---|---|" separator, then rows.
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
      const cells = (row: string) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
      const header = cells(line)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]))
      out.push(<div key={k} className="my-1.5 overflow-x-auto whitespace-normal rounded-lg border border-[var(--ui-border)]">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead className="bg-[var(--surface-subtle)]"><tr>{header.map((cell, n) => <th key={n} className="border-b border-[var(--ui-border)] px-2.5 py-1.5 font-semibold text-[var(--secondary-foreground)]">{renderInline(cell, `${k}-h${n}`, options)}</th>)}</tr></thead>
          <tbody>{rows.map((row, r) => <tr key={r} className="border-b border-[var(--ui-border)] last:border-0">{header.map((_, n) => <td key={n} className="px-2.5 py-1.5 align-top">{renderInline(row[n] ?? '', `${k}-${r}-${n}`, options)}</td>)}</tr>)}</tbody>
        </table>
      </div>)
      continue
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''))
      out.push(<blockquote key={k} className="my-0.5 border-l-4 border-[var(--control-border)] pl-3 text-[var(--secondary-foreground)]">{quote.map((q, n) => <Fragment key={n}>{n > 0 && <br />}{renderInline(q, `${k}-${n}`, options)}</Fragment>)}</blockquote>)
      continue
    }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*•]\s+/, ''))
      out.push(<ul key={k} className="my-0.5 list-disc pl-6">{items.map((item, n) => <li key={n}>{renderInline(item, `${k}-${n}`, options)}</li>)}</ul>)
      continue
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = []
      const first = Number(line.match(/\d+/)?.[0] ?? 1)
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ''))
      out.push(<ol key={k} start={first} className="my-0.5 list-decimal pl-6">{items.map((item, n) => <li key={n}>{renderInline(item, `${k}-${n}`, options)}</li>)}</ol>)
      continue
    }
    out.push(<Fragment key={k}>{renderInline(line, k, options)}{i < lines.length - 1 && <br />}</Fragment>)
    i++
  }
  return out
}

export function formatMessage(body: string, options: FormatOptions = {}): ReactNode {
  const parts = body.split(/```/)
  // Odd parts sit between ``` fences; an unclosed fence is shown as plain text.
  const closed = parts.length % 2 === 1
  return parts.map((part, index) => {
    if (index % 2 === 1 && (closed || index < parts.length - 1)) {
      return <pre key={index} className="my-1 overflow-x-auto whitespace-pre rounded-lg border border-[var(--ui-border)] bg-[var(--surface-subtle)] p-3 font-mono text-[12.5px] leading-5 text-[var(--foreground)]">{part.replace(/^\n/, '').replace(/\n$/, '')}</pre>
    }
    const text = index % 2 === 1 ? '```' + part : part
    return <Fragment key={index}>{renderLines(index > 0 ? text.replace(/^\n/, '') : text, String(index), options)}</Fragment>
  })
}
