import { expect, test } from 'vitest'
import { hingeOf } from '@/viewTransition'

test('an odd PDF page is a right-hand page, so the cover hinges on the left', () => {
  expect(hingeOf({ kind: 'pdf', page: 1 })).toBe('left')
  expect(hingeOf({ kind: 'pdf', page: 37 })).toBe('left')
})

test('an even PDF page is a left-hand page, so the cover hinges on the right', () => {
  expect(hingeOf({ kind: 'pdf', page: 2 })).toBe('right')
  expect(hingeOf({ kind: 'pdf', page: 450 })).toBe('right')
})

test('EPUB and a book with no saved position count as a right-hand page', () => {
  expect(hingeOf({ kind: 'epub', cfi: 'epubcfi(/6/4!/4/2)' })).toBe('left')
  expect(hingeOf(null)).toBe('left')
})
