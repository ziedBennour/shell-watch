import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const AT = Date.UTC(2026, 11, 5, 15, 2, 58)
const two = (n: number) => String(n).padStart(2, '0')
const hms = (ms: number) => {
  const d = new Date(ms)
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

const REPLY = {
  plugin: 'shell-watch',
  component: 'AssistantMessage',
  requestId: 'row-1',
  props: { text: 'Salon créé.', isFirstOfReply: true },
} as const

const CALL = {
  plugin: 'shell-watch',
  component: 'ToolUse',
  requestId: 'toolu_1',
  props: {
    tool_use_id: 'toolu_1',
    tool: 'Bash',
    input: { command: 'ls' },
    isRunning: false,
    isErrored: false,
    isInterrupted: false,
  },
} as const

/** The button on, and the rows' times as `session.append` noted them. */
const seed = (on: Parameters<TestBody>[1], isOn: boolean, times: Record<string, number>) =>
  on('state.get', ($, e, next) =>
    e.key === 'stamps'
      ? { value: { value: { shape: 'stamps-1', value: isOn }, version: 1 } }
      : e.key === 'stampAt'
        ? { value: { value: times[(e as { id?: string }).id ?? ''], version: 1 } }
        : next(e),
  )

test('the console: a reply and a tool call have their time before the dot', async ($, on) => {
  mock.store(on)
  seed(on, true, { 'row-1': AT, toolu_1: AT + 3000 })
  const reply = await $.ui.mount({ ...REPLY, surface: 'terminal' })
  expect((await reply.find({ type: 'Text', text: /^\d\d:\d\d:\d\d $/ }))?.text).toBe(`${hms(AT)} `)
  await reply.unmount()
  const call = await $.ui.mount({ ...CALL, surface: 'terminal' })
  expect((await call.find({ type: 'Text', text: /^\d\d:\d\d:\d\d $/ }))?.text).toBe(`${hms(AT + 3000)} `)
  await call.unmount()
})

test("a reply's further block and a row with no time known: blanks, so the dots line up", async ($, on) => {
  mock.store(on)
  seed(on, true, { 'row-1': AT })
  const more = await $.ui.mount({ ...REPLY, props: { ...REPLY.props, isFirstOfReply: false }, surface: 'terminal' })
  expect((await more.find({ type: 'Text', text: /^ +$/ }))?.text).toBe(' '.repeat(9))
  await more.unmount()
  const call = await $.ui.mount({ ...CALL, surface: 'terminal' })
  expect((await call.find({ type: 'Text', text: /^ +$/ }))?.text).toBe(' '.repeat(9))
  await call.unmount()
})

test("a call's result: shifted under the call", async ($, on) => {
  mock.store(on)
  seed(on, true, {})
  const result = await $.ui.mount({
    plugin: 'shell-watch',
    component: 'ToolResult',
    requestId: 'toolu_1',
    props: { tool_use_id: 'toolu_1', tool: 'Bash', output: { stdout: 'ok', stderr: '' }, isErrored: false },
    surface: 'terminal',
  })
  expect((await result.find({ type: 'Text', text: /^ +$/ }))?.text).toBe(' '.repeat(9))
  await result.unmount()
})

test('the button off: the rows as the engine draws them', async ($, on) => {
  mock.store(on)
  seed(on, false, { 'row-1': AT })
  const off = await $.ui.mount({ ...REPLY, surface: 'terminal' })
  expect(await off.find({ type: 'Text', text: /^\d\d:\d\d:\d\d $/ })).toBeUndefined()
  await off.unmount()
})

test('off the terminal: the rows as the engine draws them', async ($, on) => {
  mock.store(on)
  seed(on, true, { 'row-1': AT })
  const desk = await $.ui.mount({ ...REPLY, surface: 'desktop' })
  expect(await desk.find({ type: 'Text', text: /^\d\d:\d\d:\d\d $/ })).toBeUndefined()
  await desk.unmount()
})
