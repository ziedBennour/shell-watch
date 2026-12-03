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
// Cache reads are left out of the token part: a big one changes nothing.
const model = (usd: number, tokens: number, time: number) => ({
  usd,
  input: tokens,
  cacheWrite: 0,
  cacheRead: 999_999,
  output: 0,
  time,
})
const span = {
  open: 0,
  work: 40 * MIN,
  usd: 1.2,
  models: { 'claude-opus-5-5': model(1, 710, 25 * MIN), 'claude-sonnet-5-5': model(0.2, 290, 0) },
}
// The last 24 hours: Opus alone.
const day = { open: 0, work: 20 * MIN, usd: 0.5, models: { 'claude-opus-5-5': model(0.5, 500, 10 * MIN) } }
const total = {
  open: 0,
  work: 21 * 60 * MIN,
  usd: 40.1,
  models: { 'claude-opus-5-5': model(35, 800, 0), 'claude-sonnet-5-5': model(5.1, 200, 0) },
}
const VIEW = { root: 'C:\projet', session: span, day, week: span, weekReset: true, total, since: '2026-10-30' }

test('Projet: a table, séance 24h 7j total as rows, each model its cost and token parts as columns', async ($, on) => {
  mock.store(on)
  mock.env(on, {})
  // The view as the mod last drew it, kept under its shape.
  on('state.get', ($, e, next) =>
    e.key === 'project' ? { value: { value: { shape: 'project-5', value: VIEW }, version: 1 } } : next(e),
  )
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const text = async (re: RegExp) => (await ui.find({ type: 'Text', text: re }))?.text
    expect(await text(/Sonnet 5\.5$/)).toBe('                          tous      Opus 5.5    Sonnet 5.5')
    expect(await text(/travail .* token$/)).toBe('           coût  travail   $/h   coût  token   coût  token')
    expect(await text(/^séance/)).toBe('séance    $1.20      40m  1,80    83%    71%    17%    29%')
    // A model with nothing in a span: dashes.
    expect(await text(/^24h/)).toBe('24h       $0.50      20m  1,50   100%   100%      –      –')
    expect(await text(/^7j/)).toBe('7j        $1.20      40m  1,80    83%    71%    17%    29%')
    expect(await text(/^total/)).toBe('total    $40.10    21h00  1,91    87%    80%    13%    20%')
    await ui.unmount()
  }
})
