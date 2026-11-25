import { safeHref } from '../../../shared/lib'
import type { Opportunity } from './types'

export type ContactChip =
  | { kind: 'email'; value: string; href: string }
  | { kind: 'link' | 'form'; href?: string }
  | { kind: 'dm' }

// Deliberately strict: the value comes from untrusted post text and ends up in a mailto: href,
// so no `?`, `&`, `#`, `%`, quotes, spaces or brackets (they would add headers or recipients).
const EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/

/** How to reach the poster, only with values that are safe to link; null when there is nothing to show. */
export function contactChip(o: Pick<Opportunity, 'contact_channel' | 'contact_value'>): ContactChip | null {
  const value = o.contact_value
  switch (o.contact_channel) {
    case 'email':
      return value.length <= 254 && EMAIL.test(value) ? { kind: 'email', value, href: `mailto:${value}` } : null
    case 'link': {
      const href = safeHref(value)
      return href ? { kind: 'link', href } : null
    }
    case 'form': {
      const href = safeHref(value)
      return href ? { kind: 'form', href } : { kind: 'form' }
    }
    case 'dm':
      return { kind: 'dm' }
    default:
      return null
  }
}

/** The start of a post, cut on a word with an ellipsis when longer than `limit` characters. */
export function postExcerpt(text: string, limit = 280): { text: string; truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false }
  const cut = text.slice(0, limit)
  const space = cut.search(/\s\S*$/)
  return { text: `${(space > limit / 2 ? cut.slice(0, space) : cut).trimEnd()}…`, truncated: true }
}

/** The role the post was read as, or the post's first non-empty line. */
export function postTitle(o: Pick<Opportunity, 'title' | 'description'>): string {
  const title = o.title.trim()
  if (title) return title
  return (
    o.description
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) ?? ''
  )
}
