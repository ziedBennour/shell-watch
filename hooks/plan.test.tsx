import { expect, test } from 'claude-code/testing'

import { dressPlan, dressPlanTree } from './plan'
import type { PlanRow } from './plan'

const mark = (text: string) => ({ text, color: 'inactive' })
const ROWS: PlanRow[] = [
  { line: 1, runs: [mark('   '), mark(''), { text: 'Un plan', bold: true, color: 'planMode' }] },
  { line: 0, runs: [] },
  { line: 2, runs: [mark(' ~ '), mark(''), { text: 'Étapes', bold: true }] },
  { line: 3, runs: [mark(' ~ '), mark('1. '), { text: 'Installer', bold: true }, { text: ' le ' }, { text: 'service', color: 'text', backgroundColor: 'diffAdded' }] },
  { line: 3, runs: [{ text: '      ' }, { text: 'sur le VPS' }] },
  { line: 4, runs: [mark(' + '), mark('   - '), { text: 'avec Caddy', color: 'text', backgroundColor: 'diffAdded' }] },
  { line: 5, runs: [mark(' - '), mark('   - '), { text: 'à la main', color: 'text', backgroundColor: 'diffRemoved', strikethrough: true }] },
  { line: 6, runs: [mark('   '), mark('2. '), { text: 'Tester' }] },
  { line: 6, isThread: true, runs: [{ text: '   ● Une réponse' }] },
]
const textOf = (row: PlanRow) => row.runs.map(r => r.text).join('')
const missing = (value: unknown): boolean =>
  value === undefined || (value !== null && typeof value === 'object' && Object.values(value).some(missing))

test('one row in, one row out: clicks and comments land on the same line', () => {
  const out = dressPlan(ROWS, 60)
  expect(out.map(r => r.line)).toEqual(ROWS.map(r => r.line))
  expect(out.every(r => [...textOf(r)].length <= 60)).toBe(true)
  expect(missing(out)).toBe(false)
})

test('bars, thread and legend in place of the colored grounds', () => {
  const out = dressPlan(ROWS, 60)
  expect(textOf(out[0]!)).toBe('   Un plan   ▎1 nouvelle   ▎2 modifiées   ▎1 retirée')
  expect(textOf(out[3]!)).toBe(' ▎ 1  Installer le service')
  expect(textOf(out[4]!)).toBe(' ▎ │  sur le VPS')
  expect(textOf(out[5]!)).toBe(' ▎ │  • avec Caddy')
  expect(textOf(out[7]!)).toBe('   2  Tester')
  expect(out.flatMap(r => r.runs).some(r => r.backgroundColor)).toBe(false)
})

test('a comment row, a dressed plan and an unknown tree are left as they are', () => {
  const out = dressPlan(ROWS, 60)
  expect(out[8]).toEqual(ROWS[8]!)
  expect(dressPlan(out, 60)).toEqual(out)
  const tree = { type: 'Box', props: {}, children: [{ type: 'Client', props: { key: 'other', props: { rows: 3 } } }, 'texte'] }
  expect(dressPlanTree(tree)).toEqual(tree)
})
