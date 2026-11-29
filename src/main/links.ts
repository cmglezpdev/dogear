// A link the app hands to the system: mailto, or http(s) to another origin than the page itself.
// With no parseable current URL (the page has not loaded yet), every http(s) link is external.
export function isExternalLink(url: string, currentUrl: string): boolean {
  if (!URL.canParse(url)) return false

  const target = new URL(url)

  if (target.protocol === 'mailto:') return true
  if (!['http:', 'https:'].includes(target.protocol)) return false

  return !URL.canParse(currentUrl) || target.origin !== new URL(currentUrl).origin
}
