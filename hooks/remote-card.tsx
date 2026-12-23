import type { EngineInterface } from 'claude-code'

import type { RemoteAgent, RemoteMachine } from '../types'
import { C, clockHM, cut, fmtDur, prettyModel } from './format'
import { type Target, isRemoteOpen } from './remote'

type Table = ReturnType<EngineInterface['ui']['resolve']>
type Drawing = { ui: Table; now: number; inner: number; spin: string }

const QUESTION_LINES = 6
const WARM_MS = 60 * 60_000

/** The title's note: what waits for an answer first. */
export function remoteNote(machines: RemoteMachine[]): { text: string; isAsking: boolean } {
  const all = machines.flatMap(m => m.agents)
  const count = (status: string) => all.filter(a => a.status === status).length
  const asking = count('question')
  const running = count('en cours')
  const cutOff = count('interrompu')
  const text = [
    asking ? `${asking} question${asking > 1 ? 's' : ''} en attente` : '',
    running ? `${running} en cours` : '',
    cutOff ? `${cutOff} interrompu${cutOff > 1 ? 's' : ''}` : '',
  ].filter(Boolean)
  return { text: text.join(' · ') || (machines.length ? 'aucun agent au travail' : ''), isAsking: asking > 0 }
}

const look = (a: RemoteAgent, spin: string) =>
  a.status === 'en cours'
    ? { glyph: spin, color: C.accent }
    : a.status === 'question'
      ? { glyph: '?', color: C.orange }
      : a.status === 'fini'
        ? { glyph: '✓', color: C.mint }
        : a.status === 'erreur'
          ? { glyph: '✗', color: C.red }
          : { glyph: '■', color: C.orange }

/** "mémoire 84k": the conversation's size; resuming an ended agent is cheap while it is warm. */
const memoryOf = (a: RemoteAgent, now: number) => {
  if (!a.memory) return ''
  const heat = a.status === 'en cours' || a.status === 'question' ? '' : now - a.changedAt < WARM_MS ? ' chaude' : ' froide'
  return ` · mémoire ${Math.round(a.memory / 1000)}k${heat}`
}

function agentRow(a: RemoteAgent, { ui, now, inner, spin }: Drawing) {
  const { Box, Text } = ui
  const { glyph, color } = look(a, spin)
  const isOn = isRemoteOpen(a)
  const isAsking = a.status === 'question'
  const model = prettyModel(a.model)
  const when = isOn ? `+${fmtDur(now - a.startedAt)}` : clockHM(a.changedAt)
  // glyph 3, the start 5, " → " 3 and the gaps
  const room = Math.max(8, inner - model.length - a.effort.length - when.length - a.project.length - 20)
  const lines = isAsking ? (a.question ?? '').split('\n').filter(l => l.trim()) : []
  return (
    <Box key={`remote-${a.id}`} flexDirection="column" marginTop={1}>
      <Text wrap="truncate-end">
        <Text color={color} bold>{` ${glyph} `}</Text>
        <Text color={C.accent}>{model}</Text>
        <Text color={C.sub}>{` ${a.effort}  ${clockHM(a.startedAt)}`}</Text>
        <Text color={C.dim}> → </Text>
        <Text color={isOn ? color : C.sub}>{when}</Text>
        <Text color={isOn ? C.text : C.textSoft} bold>{`  ${cut(a.title, room)}`}</Text>
        <Text color={C.sub}>{`  ${a.project}`}</Text>
      </Text>
      {isAsking ? (
        <Text wrap="truncate-end">
          <Text>{'   '}</Text>
          <Text color={C.base} backgroundColor={C.orange} bold>{' ATTEND UNE RÉPONSE '}</Text>
          <Text color={C.dim}>{` depuis ${fmtDur(now - a.changedAt)}${memoryOf(a, now)}`}</Text>
        </Text>
      ) : (
        <Text color={C.dim} wrap="truncate-end">{`   ${a.status}${memoryOf(a, now)}`}</Text>
      )}
      {lines.slice(0, QUESTION_LINES).map((l, i) => (
        <Text key={`q-${i}`} color={C.text} wrap="truncate-end">{`   ${l}`}</Text>
      ))}
      {lines.length > QUESTION_LINES ? <Text color={C.dim}>{'   …'}</Text> : null}
    </Box>
  )
}

/** Each machine: its name, then its agents, or why there is none to show. */
export function remoteRows(targets: Target[], machines: RemoteMachine[], d: Drawing) {
  const { Box, Text } = d.ui
  return targets.map(t => {
    const m = machines.find(x => x.name === t.name)
    const note = !m ? 'lecture…' : (m.down ?? (m.agents.length === 0 ? 'aucun agent' : ''))
    return (
      <Box key={`machine-${t.name}`} flexDirection="column" marginTop={1}>
        <Text wrap="truncate-end">
          <Text color={m?.down ? C.dim : C.text}>{t.name}</Text>
          {note ? <Text color={C.dim}>{`  ${note}`}</Text> : ''}
        </Text>
        {m?.agents.map(a => agentRow(a, d))}
      </Box>
    )
  })
}
