import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { RemoteAgent, RemoteMachine } from '../types'

// The "Autres machines" section's data: the agents `pilote` runs on other
// machines, read over ssh (`pilote liste --json`), so without a model request.
// The machines come from the mod's `machines` option; none, no section.

const POLL_MS = 30_000
const POLL_FOLDED_MS = 120_000
// The pane redraws every second while it shows; unseen this many ticks, no more ssh.
const UNSEEN_TICKS = 150
const RECENT_MS = 60 * 60_000
const COMMAND = 'exec ~/.local/bin/pilote liste --json'
const SSH = ['ssh', '-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '-o', 'ClearAllForwardings=yes']

const remote = atom({ plugin: 'shell-watch', key: 'remote' } as const, [] as RemoteMachine[], {
  shape: 'remote-1',
})

export type Target = { name: string; host: string }

/** "VPS=vps, Bureau=local" → where to look; `local` is this machine, read without ssh. */
export const parseMachines = (text: unknown): Target[] =>
  (typeof text === 'string' ? text : '')
    .split(',')
    .map(part => {
      const [name = '', host = name] = part.split('=').map(x => x.trim())
      return { name: name || host, host }
    })
    // a host starting with "-" would read as an ssh option
    .filter(t => /^[\w][\w.@:-]*$/.test(t.host))

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
// What another machine wrote is drawn in this terminal: no control character, no escape.
const text = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ').slice(0, max) : ''
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export const isRemoteOpen = (a: RemoteAgent) => ['en cours', 'question', 'interrompu'].includes(a.status)

/** The agents of `pilote liste --json`, on this machine's clock: the open ones, a question first, then those ended within the hour. */
export function parseListing(stdout: string, now: number): RemoteAgent[] | null {
  let data: unknown
  try {
    data = JSON.parse(stdout.split('\n').findLast(l => l.startsWith('{')) ?? '')
  } catch {
    return null
  }
  if (!isObj(data) || !Array.isArray(data.agents)) return null
  const skew = num(data.maintenant) ? now - num(data.maintenant) : 0
  const rank = (a: RemoteAgent) => (a.status === 'question' ? 0 : isRemoteOpen(a) ? 1 : 2)
  return data.agents
    .filter(isObj)
    .map(a => {
      const q = isObj(a.question) ? text(a.question.texte, 600) : ''
      return {
        id: text(a.id, 40),
        title: text(a.titre, 120),
        project: text(a.dossier, 300).split('/').filter(Boolean).pop() ?? '',
        status: text(a.statut, 20),
        model: text(a.modele, 60),
        effort: text(a.effort, 10),
        startedAt: num(a.debut) + skew,
        changedAt: num(a.maj) + skew,
        memory: num(a.memoire),
        ...(q ? { question: q } : {}),
      }
    })
    .filter(a => isRemoteOpen(a) || now - a.changedAt < RECENT_MS)
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.changedAt - a.changedAt : a.startedAt - b.startedAt))
}

/** Why a machine gave no list, in a few words. */
const reasonOf = (exitCode: number, stderr: string) =>
  exitCode !== 255
    ? 'pilote absent ou trop ancien'
    : /permission denied|host key|could not resolve/i.test(stderr)
      ? 'connexion ssh refusée'
      : 'éteinte ou hors ligne'

// Module variables: lost on reload, which only means one more read.
const polledAt = new Map<string, number>()
const polling = new Set<string>()
const misses = new Map<string, number>()
let unseen = UNSEEN_TICKS

/** The pane was drawn: someone may be looking. */
export const remoteSeen = () => {
  unseen = 0
}

async function ask($: EngineInterface, t: Target, now: number): Promise<RemoteMachine> {
  const argv = t.host === 'local' ? ['sh', '-c', COMMAND] : [...SSH, '--', t.host, COMMAND]
  const ran = await $.process.run(argv, { timeoutMs: 15_000 }).catch(() => null)
  const agents = ran?.exitCode === 0 ? parseListing(ran.stdout, now) : null
  if (agents) return { name: t.name, agents }
  const why = ran ? reasonOf(ran.exitCode ?? 255, ran.stderr) : 'éteinte ou hors ligne'
  return { name: t.name, agents: [], down: why }
}

async function poll($: EngineInterface, targets: Target[], t: Target, now: number) {
  polling.add(t.host)
  try {
    const got = await ask($, t, now)
    const missed = got.down ? (misses.get(t.host) ?? 0) + 1 : 0
    misses.set(t.host, missed)
    await update($, remote, list => {
      const was = list.find(m => m.name === t.name)
      // One failed read alone may be the network's: the last list stays.
      const now1 = got.down && missed === 1 && was && !was.down ? was : got
      return targets.flatMap(x => (x.name === t.name ? [now1] : list.filter(m => m.name === x.name)))
    })
  } finally {
    polling.delete(t.host)
  }
}

/** Once a second: reads each machine that is due, on its own, so a slow one holds nothing back. */
export async function tickRemote($: EngineInterface, targets: Target[], isFolded: boolean) {
  if (targets.length === 0 || ++unseen > UNSEEN_TICKS) return
  const now = await $.clock.now()
  for (const t of targets) {
    if (polling.has(t.host)) continue
    const at = polledAt.get(t.host)
    if (at !== undefined && now - at < (isFolded ? POLL_FOLDED_MS : POLL_MS)) continue
    polledAt.set(t.host, now)
    void poll($, targets, t, now).catch(() => undefined)
  }
}

/** What the machines last said; drawing, it subscribes the pane. */
export async function readRemote($: EngineInterface) {
  return read($, remote)
}
