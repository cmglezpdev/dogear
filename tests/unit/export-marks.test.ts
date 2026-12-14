import { expect, test } from 'vitest'
import { selectMarks } from '@shared/exportMarks'
import type { ExportOptions } from '@shared/contracts'
import { epubHighlight, epubNote, pdfInk } from './exportFixtures'

const all: ExportOptions = {
  details: true,
  highlights: true,
  notes: true,
  drawings: true,
  colors: ['yellow', 'red', 'green', 'blue'],
}

const highlight = epubHighlight('epubcfi(/6/2!/4/2/1:0)', 'Words', { body: '**Bold** idea' })
const bare = epubHighlight('epubcfi(/6/2!/4/2/1:0)', 'Words', { color: 'red' })
const note = epubNote('epubcfi(/6/2!/4/2/1:0)', '')

const ink = pdfInk(
  [
    {
      points: [
        { x: 0, y: 0 },
        { x: 0.1, y: 0.1 },
      ],
      width: 0.01,
    },
  ],
  { body: 'Look here' },
)

test('every mark goes in, with its comment as plain text', () => {
  expect(selectMarks([highlight, bare, note, ink], all)).toEqual([
    { annotation: highlight, drawn: true, comment: 'Bold idea' },
    { annotation: bare, drawn: true, comment: null },
    { annotation: note, drawn: false, comment: '' },
    { annotation: ink, drawn: true, comment: 'Look here' },
  ])
})

test('a comment survives its highlight or drawing, and a mark with neither is dropped', () => {
  expect(
    selectMarks([highlight, bare, note, ink], { ...all, highlights: false, drawings: false }),
  ).toEqual([
    { annotation: highlight, drawn: false, comment: 'Bold idea' },
    { annotation: note, drawn: false, comment: '' },
    { annotation: ink, drawn: false, comment: 'Look here' },
  ])
})

test('without notes, only what is drawn goes in', () => {
  expect(selectMarks([highlight, bare, note, ink], { ...all, notes: false })).toEqual([
    { annotation: highlight, drawn: true, comment: null },
    { annotation: bare, drawn: true, comment: null },
    { annotation: ink, drawn: true, comment: null },
  ])
})

test('a colour left out takes its marks and their comments with it', () => {
  expect(selectMarks([highlight, bare, note, ink], { ...all, colors: ['red'] })).toEqual([
    { annotation: bare, drawn: true, comment: null },
  ])
})
