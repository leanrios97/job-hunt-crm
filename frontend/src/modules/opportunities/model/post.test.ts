import { describe, expect, it } from 'vitest'
import { contactChip, postExcerpt, postTitle } from './post'

describe('contactChip', () => {
  it('links a valid email as mailto', () => {
    expect(contactChip({ contact_channel: 'email', contact_value: 'jobs@acme.io' })).toEqual({
      kind: 'email',
      value: 'jobs@acme.io',
      href: 'mailto:jobs@acme.io',
    })
  })

  it('refuses an invalid email, or one that smuggles mailto parameters', () => {
    for (const value of ['not-an-email', 'a@b', 'a b@c.io', 'a@c.io?cc=evil@x.io', 'a@c.io&bcc=x', '<x@c.io>', '', 'javascript:alert(1)@x.io']) {
      expect(contactChip({ contact_channel: 'email', contact_value: value })).toBeNull()
    }
  })

  it('links a link or a form only when the URL is safe', () => {
    expect(contactChip({ contact_channel: 'link', contact_value: 'https://acme.io/apply' })).toEqual({ kind: 'link', href: 'https://acme.io/apply' })
    expect(contactChip({ contact_channel: 'link', contact_value: 'javascript:alert(1)' })).toBeNull()
    expect(contactChip({ contact_channel: 'form', contact_value: 'https://forms.example/x' })).toEqual({ kind: 'form', href: 'https://forms.example/x' })
    expect(contactChip({ contact_channel: 'form', contact_value: 'data:text/html,x' })).toEqual({ kind: 'form' })
  })

  it('offers a DM with no value, and nothing when the channel is unknown', () => {
    expect(contactChip({ contact_channel: 'dm', contact_value: '' })).toEqual({ kind: 'dm' })
    expect(contactChip({ contact_channel: 'unknown', contact_value: 'whatever' })).toBeNull()
    expect(contactChip({ contact_channel: 'weird' as never, contact_value: 'x' })).toBeNull()
  })
})

describe('postExcerpt', () => {
  it('keeps a short text whole', () => {
    expect(postExcerpt('Hiring\nApply now', 50)).toEqual({ text: 'Hiring\nApply now', truncated: false })
  })

  it('cuts a long text on a word and marks it', () => {
    const result = postExcerpt('word '.repeat(100).trim(), 42)
    expect(result.truncated).toBe(true)
    expect(result.text.endsWith('…')).toBe(true)
    expect(result.text.length).toBeLessThanOrEqual(43)
  })
})

describe('postTitle', () => {
  it('prefers the stored title, then the first line of the post', () => {
    expect(postTitle({ title: 'Backend Dev', description: 'x' })).toBe('Backend Dev')
    expect(postTitle({ title: '  ', description: '\n  We are hiring!\nMore' })).toBe('We are hiring!')
    expect(postTitle({ title: '', description: '' })).toBe('')
  })
})
