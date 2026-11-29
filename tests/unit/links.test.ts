import { expect, test } from 'vitest'
import { isExternalLink } from '@main/links'

const app = 'http://localhost:5173/index.html'

test.each([
  ['https://example.com/page', app, true],
  ['http://example.com', 'file:///app/index.html', true],
  ['mailto:ana@example.com', app, true],
  ['http://localhost:5173/other', app, false],
  ['https://example.com', '', true],
  ['https://example.com', 'about:blank', true],
  ['javascript:alert(1)', app, false],
  ['file:///etc/passwd', app, false],
  ['not a url', app, false],
])('opens %s from %j externally: %s', (url, current, external) => {
  expect(isExternalLink(url, current)).toBe(external)
})
