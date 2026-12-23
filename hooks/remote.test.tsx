import { expect, mock, test } from 'claude-code/testing'
import { parseListing, parseMachines } from './remote'

const MIN = 60_000
// The pane draws on the real clock until the usage is read, which this test leaves out.
const NOW = Date.now()
const PANE = {
  plugin: 'shell-watch',
  component: 'Pane',
  requestId: 'shell-watch',
  props: {
    title: 'shell-watch',
    isFocused: false,
    bodyColumns: 110,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 60 },
    view: {},
  },
} as const
const OPTIONS = { options: { machines: 'Un=un, Deux=deux' } }

const agent = (id: string, statut: string, ago: number, more = {}) => ({
  id,
  titre: `Travail ${id}`,
  dossier: '/home/x/mon-projet',
  statut,
  modele: 'claude-opus-5-5',
  effort: 'high',
  debut: NOW - ago - 10 * MIN,
  maj: NOW - ago,
  memoire: 84_000,
  ...more,
})
const ran = (exitCode: number, stdout: string, stderr = '') => ({
  value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false },
})
const listing = (...agents: object[]) => JSON.stringify({ maintenant: NOW, agents })

test('the machines option: names and hosts, nothing that reads as an ssh option', async () => {
  expect(parseMachines('VPS=vps, Bureau = x@10.0.0.1 ,seul')).toEqual([
    { name: 'VPS', host: 'vps' },
    { name: 'Bureau', host: 'x@10.0.0.1' },
    { name: 'seul', host: 'seul' },
  ])
  expect(parseMachines('X=-oProxyCommand=calc, ,')).toEqual([])
  expect(parseMachines(undefined)).toEqual([])
})

test('a listing: the question first, ended ones for an hour, the other clock put right, no escape kept', async () => {
  const out = listing(
    agent('vieux', 'fini', 90 * MIN),
    agent('fini', 'fini', 20 * MIN),
    agent('tourne', 'en cours', MIN, { titre: 'a\x1b[31mb\x07' }),
    agent('demande', 'question', 2 * MIN, { question: { genre: 'question', texte: 'Bleu ?\n - oui' } }),
  )
  // This machine is 5 minutes ahead of the other.
  const got = parseListing(`bienvenue\n${out}\n`, NOW + 5 * MIN) ?? []
  expect(got.map(a => a.id)).toEqual(['demande', 'tourne', 'fini'])
  expect(got[0]?.question).toBe('Bleu ?\n - oui')
  expect(got[0]?.changedAt).toBe(NOW + 3 * MIN)
  expect(got[1]?.title).toBe('ab ')
  expect(got[1]?.project).toBe('mon-projet')
  expect(parseListing('erreur', NOW)).toBe(null)
})

test('the section: a question stands out, a machine that is off holds nothing back', OPTIONS, async ($, on) => {
  mock.store(on)
  mock.env(on, {})
  const clock = mock.clock(on, { now: NOW })
  on('command.register', () => ({ value: { command: 'x' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const asked: string[] = []
  on('process.run', async (_, e) => {
    const host = e.argv[e.argv.length - 2] ?? ''
    if (e.argv[0] !== 'ssh') return ran(1, '')
    asked.push(host)
    if (host === 'deux') {
      await clock.sleep(5000)
      return ran(255, '', 'ssh: connect to host deux port 22: Connection timed out')
    }
    const q = agent('demande', 'question', 2 * MIN, { question: { genre: 'question', texte: 'Bleu ou vert ?' } })
    return ran(0, listing(agent('tourne', 'en cours', MIN), q))
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async (re: RegExp) => (await ui.find({ type: 'Text', text: re }))?.text
  expect(await text(/^Deux/)).toBe('Deux  lecture…')

  await clock.advance(1500)
  expect(await text(/^Un/)).toBe('Un')
  expect(await text(/Autres machines/)).toBe('▾ Autres machines  1 question en attente · 1 en cours')
  expect(await text(/^ +Bleu ou vert/)).toBe('   Bleu ou vert ?')
  expect(await text(/ATTEND UNE RÉPONSE .*mémoire/)).toMatch(/depuis (1m59|2m0\d) · mémoire 84k$/)
  expect(await text(/^Deux/)).toBe('Deux  lecture…')

  await clock.advance(6000)
  expect(await text(/^Deux/)).toBe('Deux  éteinte ou hors ligne')
  expect(asked).toEqual(['un', 'deux'])

  // Every 30 seconds while unfolded, every 2 minutes once folded.
  await clock.advance(30_000)
  expect(asked.filter(h => h === 'un').length).toBe(2)
  await ui.press({ key: 'fold-remote' })
  expect(await text(/Autres machines/)).toBe('▸ Autres machines  1 question en attente · 1 en cours')
  expect(await text(/^Un/)).toBeUndefined()
  await clock.advance(60_000)
  expect(asked.filter(h => h === 'un').length).toBe(2)
  await clock.advance(70_000)
  expect(asked.filter(h => h === 'un').length).toBe(3)
  await ui.unmount()
})

test('no machine set: no section', async ($, on) => {
  mock.store(on)
  mock.env(on, {})
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Autres machines/ })).toBeUndefined()
  await ui.unmount()
})
