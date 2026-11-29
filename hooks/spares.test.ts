import { expect, test } from 'claude-code/testing'
import { mergeProc, spareClaudeDir, toProc, transcriptDirName } from './project'

const d = (usd: number, work: number) => ({ open: work, work, usd, models: {} })

test('spare folders: their ~/.claude, and a project folder as named under ~/.claude/projects', async () => {
  expect(spareClaudeDir('C:\\Users\\X\\.claude\\spares\\spare-tWomQb')).toBe('C:\\Users\\X\\.claude')
  expect(spareClaudeDir('/home/x/.claude/spares/spare-ab12/')).toBe('/home/x/.claude')
  expect(spareClaudeDir('C:\\Users\\X\\Desktop\\zoho')).toBe(undefined)
  expect(transcriptDirName('C:\\Users\\X\\Desktop\\Facturation Reze')).toBe('C--Users-X-Desktop-Facturation-Reze')
})

test('a process moved onto its own record: two stretches add up, a copy written twice counts once', async () => {
  const spare = toProc({ at: 1, days: { '2026-11-29': d(0.85, 10) }, hours: { '2026-11-29 03': d(0.85, 10) }, sid: 's', run: d(0.85, 10) })
  const proj = toProc({ at: 2, days: { '2026-11-29': d(0.86, 20), '2026-11-30': d(1, 5) }, hours: {}, sid: 's', run: d(0.86, 20) })
  const once = mergeProc(proj, spare)
  expect(Math.round((once.days['2026-11-29']?.usd ?? 0) * 100)).toBe(171)
  expect(once.days['2026-11-30']?.usd).toBe(1)
  expect(once.hours['2026-11-29 03']?.usd).toBe(0.85)
  expect(Math.round(once.run.usd * 100)).toBe(171)
  // A move cut short: the project's key already holds the spare's copy.
  const copy = mergeProc(spare, spare)
  expect(copy.days['2026-11-29']?.usd).toBe(0.85)
  expect(copy.run.usd).toBe(0.85)
})
