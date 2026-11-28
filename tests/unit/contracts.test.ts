import { expect, test } from 'vitest'
import { LocatorSchema } from '../../src/shared/contracts'
test('locators reject invalid pages and preserve EPUB anchors', () => {
  expect(LocatorSchema.safeParse({ kind: 'pdf', page: 0 }).success).toBe(false)
  expect(LocatorSchema.parse({ kind: 'epub', cfi: 'epubcfi(/6/2)' }).kind).toBe('epub')
})
