const SAFE_PROTOCOLS = new Set(['http:', 'https:'])

/**
 * `url` when it is an absolute http(s) URL with a host, else undefined. Use it for every
 * `href` built from stored data (job URLs, company websites, postings): a `javascript:` or
 * `data:` value there would run on click. Leading/trailing whitespace is refused rather
 * than trimmed, since browsers strip it and the scheme check must see what they see.
 */
export function safeHref(url: string | null | undefined): string | undefined {
  if (!url || url !== url.trim()) return undefined
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return undefined
  }
  return SAFE_PROTOCOLS.has(parsed.protocol) && parsed.hostname ? url : undefined
}
