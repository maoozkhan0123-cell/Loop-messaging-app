import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { formatMessage } from './formatMessage'

const html = (body: string) => render(<div>{formatMessage(body)}</div>).container.innerHTML

describe('formatMessage', () => {
  it('renders inline formatting', () => {
    const out = html('**bold** _italic_ ~~gone~~ `code` [site](https://example.com)')
    expect(out).toContain('<strong class="font-bold">bold</strong>')
    expect(out).toContain('<em>italic</em>')
    expect(out).toContain('<s>gone</s>')
    expect(out).toContain('>code</code>')
    expect(out).toContain('href="https://example.com"')
  })

  it('renders lists, quotes and code blocks', () => {
    const out = html('- one\n- two\n1. first\n> quoted\n```\nconst a = 1\n```')
    expect(out).toContain('<li>one</li><li>two</li>')
    expect(out).toContain('<ol start="1"')
    expect(out).toContain('<blockquote')
    expect(out).toContain('const a = 1</pre>')
  })

  it('highlights @mentions, and mentions of the reader differently', () => {
    const container = render(<div>{formatMessage('Hi @Ali Khan and @Sara, mail a@Bytechsol.com', { me: 'Sara' })}</div>).container
    const out = container.innerHTML
    const mentions = container.querySelectorAll('span')
    expect(mentions).toHaveLength(2)
    expect(mentions[0]).toHaveTextContent('@Ali Khan')
    expect(mentions[0].className).not.toBe(mentions[1].className)
    expect(out).toContain('>@Sara</span>')
    expect(out).not.toContain('>@Bytechsol.com</span>')
  })

  it('renders headings, dividers and tables instead of raw markdown symbols', () => {
    const out = html('### 1. Dashboard\n---\n| Action | Where |\n|---|---|\n| **View** tasks | Home |\n| Open | Inbox |')
    expect(out).toContain('role="heading"')
    expect(out).toContain('>1. Dashboard</span>')
    expect(out).toContain('<hr')
    expect(out).toContain('<th')
    expect(out).toContain('<strong class="font-bold">View</strong> tasks</td>')
    expect(out).not.toContain('###')
    expect(out).not.toContain('|---|')
  })

  it('does not turn unsafe links into hrefs', () => {
    expect(html('[x](javascript:alert(1))')).not.toContain('href="javascript')
  })
})
