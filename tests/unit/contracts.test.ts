import { expect, test } from 'vitest'
import { BookDetailsSchema, LocatorSchema } from '@shared/contracts'

test('locators reject invalid pages and preserve EPUB anchors', () => {
  expect(LocatorSchema.safeParse({ kind: 'pdf', page: 0 }).success).toBe(false)
  expect(LocatorSchema.parse({ kind: 'epub', cfi: 'epubcfi(/6/2)' }).kind).toBe('epub')
})

const details = {
  title: 'Title',
  author: null,
  description: null,
  publisher: null,
  published: null,
  language: null,
  source_url: null,
  series: null,
  series_number: null,
  isbn: null,
}

test('book details trim text, turn blank text into nothing and need a title', () => {
  expect(BookDetailsSchema.parse({ ...details, title: ' A ', author: '  ', isbn: '' })).toEqual({
    ...details,
    title: 'A',
  })

  for (const title of ['', '  ', 'x'.repeat(501), null])
    expect(BookDetailsSchema.safeParse({ ...details, title }).success).toBe(false)

  expect(BookDetailsSchema.safeParse({ ...details, pages: 3 }).success).toBe(false)
  expect(BookDetailsSchema.safeParse({ title: 'Only a title' }).success).toBe(false)
})

test.each([
  [
    'published',
    ['1999', '1999-12', '2024-02-29'],
    ['99', '1999-13', '2023-02-29', '1999-1', 'May'],
  ],
  ['language', ['en', 'pt-BR', 'zh-Hant-TW'], ['en_US', 'not a language', 'e']],
  [
    'source_url',
    ['https://example.com/a?b=c', 'http://localhost:8080'],
    ['example.com', 'javascript:alert(1)', 'file:///etc/passwd', 'https://'],
  ],
  ['series_number', [0, 1.5, 12], [-1, Infinity, NaN, '2']],
  [
    'isbn',
    ['9780306406157', '978-0-306-40615-7', '0 306 40615 2', '080442957X'],
    ['123', '97803064061571', 'X'.repeat(10)],
  ],
])('book details accept only a valid %s', (field, valid, invalid) => {
  for (const value of valid)
    expect(BookDetailsSchema.parse({ ...details, [field]: value })).toMatchObject({
      [field]: value,
    })

  for (const value of invalid)
    expect(BookDetailsSchema.safeParse({ ...details, [field]: value }).success).toBe(false)
})
