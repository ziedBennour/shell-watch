import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'shell-watch',
  component: 'Pane',
  requestId: 'shell-watch',
  props: {
    title: 'shell-watch',
    isFocused: false,
    bodyColumns: 100,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 60 },
    view: {},
  },
} as const

const MIN = 60_000
const model = (usd: number, time: number) => ({ usd, input: 1, cacheWrite: 0, cacheRead: 0, output: 0, time })
const span = {
  open: 0,
  work: 40 * MIN,
  usd: 1.2,
  models: { 'claude-opus-5-5': model(1, 25 * MIN), 'claude-sonnet-5-5': model(0.2, 0) },
}
// The last 24 hours: Opus alone.
const day = { open: 0, work: 20 * MIN, usd: 0.5, models: { 'claude-opus-5-5': model(0.5, 10 * MIN) } }
const total = {
  open: 0,
  work: 21 * 60 * MIN,
  usd: 40.1,
  models: { 'claude-opus-5-5': model(35, 0), 'claude-sonnet-5-5': model(5.1, 0) },
}
const VIEW = { root: 'C:\projet', session: span, day, week: span, weekReset: true, total, since: '2026-10-30' }

test('Projet: a table, the models as rows, séance 24h 7j total as columns', async ($, on) => {
  mock.store(on)
  mock.env(on, {})
  // The view as the mod last drew it, kept under its shape.
  on('state.get', ($, e, next) =>
    e.key === 'project' ? { value: { value: { shape: 'project-5', value: VIEW }, version: 1 } } : next(e),
  )
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const text = async (re: RegExp) => (await ui.find({ type: 'Text', text: re }))?.text
    expect(await text(/séance/)).toBe('            séance        24h          7j       total')
    expect(await text(/^Opus/)).toBe('Opus 5.5     $1.00 83%  $0.50 100%  $1.00 83%  $35.00 87%')
    // A model with nothing in a span: a dash.
    expect(await text(/^Sonnet/)).toBe('Sonnet 5.5   $0.20 17%      –       $0.20 17%   $5.10 13%')
    expect(await text(/^tous/)).toBe('tous         $1.20      $0.50       $1.20      $40.10')
    expect(await text(/^travail/)).toBe('travail        40m        20m         40m       21h00')
    expect(await text(/^\$\/h/)).toBe('$/h           1,80       1,50        1,80        1,91')
    await ui.unmount()
  }
})
