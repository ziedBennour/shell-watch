import type { ModelDay, ProjDay } from '../types'

// The Projet section's records: what a project costs and how long it was
// worked on, per day, per session process, per model.
//
// $.store keeps one key per process (`proj-1|<root>|p|<id>`), written by that
// process alone, so sessions running side by side never write over each other.
// Days before yesterday no longer change: they move into one archive key per
// project (`proj-1|<root>|a`), each day with the ids of the processes it holds.
// A day a process key still has while the archive names it is skipped, so a
// move counts once, and a process deletes its own day only on a later pass that
// still finds it in the archive (a write lost to a race is merged again).
//
// A process also keeps its last 8 days by the hour (what the 7-day window's
// first day needs, cut at its reset), and its session's total with that
// session's id (what the current session needs: the processes of one session,
// a resume after a restart, add up). A dead process's key stays while it
// holds such hours.

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const emptyDay = (): ProjDay => ({ open: 0, work: 0, usd: 0, models: {} })
export const emptyModel = (): ModelDay => ({ usd: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, time: 0 })

const obj = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/
const HOUR_KEY = /^\d{4}-\d{2}-\d{2} \d{2}$/

/** A stored day read back, every field checked. */
export const toDay = (v: unknown): ProjDay => {
  const o = obj(v)
  const d: ProjDay = { open: num(o.open), work: num(o.work), usd: num(o.usd), models: {} }
  for (const [id, m] of Object.entries(obj(o.models))) {
    const x = obj(m)
    d.models[id] = {
      usd: num(x.usd),
      input: num(x.input),
      cacheWrite: num(x.cacheWrite),
      cacheRead: num(x.cacheRead),
      output: num(x.output),
      // absent before 0.20.0: 0
      time: num(x.time),
    }
  }
  return d
}

const toDays = (v: unknown, key = DAY_KEY): Record<string, ProjDay> => {
  const out: Record<string, ProjDay> = {}
  for (const [k, d] of Object.entries(obj(v))) if (key.test(k)) out[k] = toDay(d)
  return out
}

/**
 * One process's record: when it last wrote, its days, its last days by the
 * hour, and the total of the session it counts for (`sid`).
 */
export type ProcRec = {
  at: number
  days: Record<string, ProjDay>
  hours: Record<string, ProjDay>
  sid: string
  run: ProjDay
}
export const toProc = (v: unknown): ProcRec => {
  const o = obj(v)
  return {
    at: num(o.at),
    days: toDays(o.days),
    hours: toDays(o.hours, HOUR_KEY),
    sid: typeof o.sid === 'string' ? o.sid : '',
    run: toDay(o.run),
  }
}

/** A project's archived days, each with the processes it holds. */
export type Archive = { days: Record<string, { from: string[]; rec: ProjDay }> }
export const toArchive = (v: unknown): Archive => {
  const out: Archive = { days: {} }
  for (const [k, a] of Object.entries(obj(obj(v).days))) {
    if (!DAY_KEY.test(k)) continue
    const from = obj(a).from
    out.days[k] = {
      from: Array.isArray(from) ? from.filter((x): x is string => typeof x === 'string') : [],
      rec: toDay(obj(a).rec),
    }
  }
  return out
}

export const addInto = (to: ProjDay, from: ProjDay) => {
  to.open += from.open
  to.work += from.work
  to.usd += from.usd
  for (const [id, m] of Object.entries(from.models)) {
    const t = (to.models[id] ??= emptyModel())
    t.usd += m.usd
    t.input += m.input
    t.cacheWrite += m.cacheWrite
    t.cacheRead += m.cacheRead
    t.output += m.output
    t.time += m.time
  }
}

/** Stored as whole ms and tokens, $ to a millionth. */
export const roundDay = (d: ProjDay): ProjDay => {
  const r = (n: number) => Math.round(n)
  const u = (n: number) => Math.round(n * 1e6) / 1e6
  return {
    open: r(d.open),
    work: r(d.work),
    usd: u(d.usd),
    models: Object.fromEntries(
      Object.entries(d.models).map(([id, m]) => [
        id,
        {
          usd: u(m.usd),
          input: r(m.input),
          cacheWrite: r(m.cacheWrite),
          cacheRead: r(m.cacheRead),
          output: r(m.output),
          time: r(m.time),
        },
      ]),
    ),
  }
}

const two = (n: number) => String(n).padStart(2, '0')

/** The local day of a time: "2026-11-18". */
export const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** The local hour of a time: "2026-11-18 21". */
export const hourKey = (ms: number) => `${dayKey(ms)} ${two(new Date(ms).getHours())}`

/** The day `n` days from the one of `ms` (n < 0: before). */
export const dayShift = (ms: number, n: number) => {
  const d = new Date(ms)
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12).getTime())
}

/** "2026-11-18" → the local noon of that day, in ms. */
export const dayTime = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12).getTime()
}

/** Every process's days of a project as one per day: the archive, then each process's days it does not hold. */
export const mergeDays = (archive: Archive, procs: Iterable<readonly [string, Record<string, ProjDay>]>) => {
  const out = new Map<string, ProjDay>()
  const add = (day: string, rec: ProjDay) => {
    let d = out.get(day)
    if (!d) out.set(day, (d = emptyDay()))
    addInto(d, rec)
  }
  for (const [day, a] of Object.entries(archive.days)) add(day, a.rec)
  for (const [pid, days] of procs) {
    for (const [day, rec] of Object.entries(days)) if (!archive.days[day]?.from.includes(pid)) add(day, rec)
  }
  return out
}

/** The days from `from` on (all of them without it), summed. */
export const sumDays = (days: ReadonlyMap<string, ProjDay>, from?: string) => {
  const out = emptyDay()
  for (const [day, rec] of days) if (from === undefined || day >= from) addInto(out, rec)
  return out
}

/** A process whose key was not written for this long has ended. */
export const DEAD_MS = 2 * DAY

/** Hours are kept for the days from this one on: the 7-day window's first day and a margin. */
export const hoursFrom = (now: number) => dayShift(now, -8)

/** The hours still kept. */
export const keptHours = (hours: Record<string, ProjDay>, now: number) => {
  const from = hoursFrom(now)
  return Object.fromEntries(Object.entries(hours).filter(([h]) => h.slice(0, 10) >= from))
}

/**
 * The project since `start`: the whole days after its day, then that day's
 * hours from the one `start` falls in (a day recorded before hours were kept
 * counts from the next one).
 */
export const sumSince = (start: number, days: ReadonlyMap<string, ProjDay>, hours: Iterable<Record<string, ProjDay>>) => {
  const out = emptyDay()
  const first = dayKey(start)
  const from = hourKey(start)
  for (const [day, rec] of days) if (day > first) addInto(out, rec)
  for (const hs of hours) for (const [h, rec] of Object.entries(hs)) if (h.slice(0, 10) === first && h >= from) addInto(out, rec)
  return out
}

/**
 * What a pass of compaction does, decided from what was read: the days to
 * merge into the archive, the days a process can drop, the keys to delete.
 */
export const planCompaction = (
  now: number,
  archive: Archive,
  mine: { pid: string; days: Record<string, ProjDay> },
  others: ReadonlyMap<string, { pid: string; rec: ProcRec }>,
) => {
  const yesterday = dayShift(now, -1)
  const held = (pid: string, day: string) => archive.days[day]?.from.includes(pid) ?? false
  const merge: { pid: string; day: string; rec: ProjDay }[] = []
  const drop: string[] = []
  const remove: string[] = []
  for (const [day, rec] of Object.entries(mine.days)) {
    if (day >= yesterday) continue
    if (held(mine.pid, day)) drop.push(day)
    else merge.push({ pid: mine.pid, day, rec })
  }
  const hourDay = hoursFrom(now)
  for (const [key, { pid, rec }] of others) {
    if (rec.at > now - DEAD_MS) continue
    const days = Object.keys(rec.days)
    if (days.some(d => d >= yesterday)) continue
    const left = days.filter(d => !held(pid, d))
    if (left.length > 0) for (const day of left) merge.push({ pid, day, rec: rec.days[day] as ProjDay })
    else if (!Object.keys(rec.hours).some(h => h.slice(0, 10) >= hourDay)) remove.push(key)
  }
  return { merge, drop, remove }
}

/** Merges days into an archive, each process's day once. */
export const mergeArchive = (archive: Archive, merge: readonly { pid: string; day: string; rec: ProjDay }[]) => {
  for (const { pid, day, rec } of merge) {
    const a = (archive.days[day] ??= { from: [], rec: emptyDay() })
    if (a.from.includes(pid)) continue
    addInto(a.rec, rec)
    a.from.push(pid)
  }
  return archive
}

export const roundArchive = (a: Archive): Archive => ({
  days: Object.fromEntries(Object.entries(a.days).map(([k, v]) => [k, { from: v.from, rec: roundDay(v.rec) }])),
})

// --- the project's records in its git repository --------------------------------
//
// Each machine writes its own file, `.shell-watch/<machine>.json`, at each
// commit Claude makes: what this machine counted for the project, as entries
// of a day and the processes it holds. A clone on another machine reads every
// file and adds what its own store does not hold, so the totals follow the
// repository. Process ids are unique on every machine: a (process, day) pair
// counts once, wherever it is read from.

/** A day and the processes it holds, summed. */
export type GitEntry = { day: string; from: string[]; rec: ProjDay }

export const GIT_DIR = '.shell-watch'

export const toGitEntries = (v: unknown): GitEntry[] => {
  const list = obj(v).entries
  if (!Array.isArray(list)) return []
  const out: GitEntry[] = []
  for (const x of list) {
    const o = obj(x)
    const day = typeof o.day === 'string' ? o.day : ''
    const from = Array.isArray(o.from) ? o.from.filter((p): p is string => typeof p === 'string' && p !== '') : []
    if (DAY_KEY.test(day) && from.length > 0) out.push({ day, from, rec: toDay(o.rec) })
  }
  return out
}

/** This machine's entries for the project: the archive's days, then each process's days it does not hold. */
export const localEntries = (archive: Archive, procs: Iterable<readonly [string, Record<string, ProjDay>]>) => {
  const out: GitEntry[] = Object.entries(archive.days).map(([day, a]) => ({ day, from: [...a.from], rec: a.rec }))
  for (const [pid, days] of procs) {
    for (const [day, rec] of Object.entries(days)) if (!archive.days[day]?.from.includes(pid)) out.push({ day, from: [pid], rec })
  }
  return out
}

const pairs = (e: GitEntry) => e.from.map(pid => `${pid}|${e.day}`)

/**
 * The entries of `lists` that `local` does not count, each (process, day)
 * once: an entry sharing a pair with one already taken is left out whole.
 */
export const foreignEntries = (local: readonly GitEntry[], lists: Iterable<readonly GitEntry[]>) => {
  const seen = new Set(local.flatMap(pairs))
  const out: GitEntry[] = []
  for (const list of lists) {
    for (const e of list) {
      const ps = pairs(e)
      if (ps.some(p => seen.has(p))) continue
      for (const p of ps) seen.add(p)
      out.push(e)
    }
  }
  return out
}

/** Entries as days, summed. */
export const entryDays = (entries: Iterable<GitEntry>) => {
  const out = new Map<string, ProjDay>()
  for (const e of entries) {
    let d = out.get(e.day)
    if (!d) out.set(e.day, (d = emptyDay()))
    addInto(d, e.rec)
  }
  return out
}

/**
 * This machine's file: its entries now, and those its last file held that
 * its store no longer does (a store lost, a clone moved), so nothing written
 * once is lost. One entry per line, by day, for readable diffs.
 */
export const gitFileText = (machine: string, local: readonly GitEntry[], previous: readonly GitEntry[]) => {
  const all = [...local, ...foreignEntries(local, [previous])]
    .map(e => ({ day: e.day, from: [...e.from].sort(), rec: roundDay(e.rec) }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (a.from[0] ?? '') < (b.from[0] ?? '') ? -1 : 1))
  const lines = all.map(e => `    ${JSON.stringify(e)}`)
  return `{\n  "v": 1,\n  "machine": ${JSON.stringify(machine)},\n  "entries": [\n${lines.join(',\n')}${lines.length ? '\n' : ''}  ]\n}\n`
}

// --- moving a folder's records into a project -----------------------------------
//
// A session counts for the folder it started in: work done on a project from
// another folder (a session started on the Desktop) is moved into it by hand,
// every process key and the archive of that folder under the project's prefix.
// A move begun before and cut short is finished, not counted twice: each
// (process, day) pair the project already holds stays as it is.

/** A key of the Projet records: its folder, and its process (none: the folder's archive). */
export const parseProjKey = (key: string): { root: string; pid?: string } | null => {
  if (!key.startsWith('proj-1|')) return null
  const rest = key.slice('proj-1|'.length)
  if (rest.endsWith('|a')) return rest.length > 2 ? { root: rest.slice(0, -2) } : null
  const m = /^(.+)\|p\|([^|]+)$/.exec(rest)
  return m ? { root: m[1] as string, pid: m[2] as string } : null
}

/** A folder as typed or stored, to compare: quotes, separators, a trailing one and, on Windows, case set aside. */
export const folderKey = (path: string) => {
  const p = path
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .replace(/[\\/]+/g, '/')
    .replace(/(.)\/$/, '$1')
  return /^[A-Za-z]:/.test(p) || p.startsWith('~') ? p.toLowerCase() : p
}

const sameDay = (a: ProjDay, b: ProjDay) => JSON.stringify(roundDay(a)) === JSON.stringify(roundDay(b))

/** Two records of one day: one when they are the same (a move cut short, written twice), else summed (two stretches of the process, one per folder). */
const joinDay = (a: ProjDay, b: ProjDay) => {
  if (sameDay(a, b)) return a
  const out = emptyDay()
  addInto(out, a)
  addInto(out, b)
  return out
}

const joinDays = (into: Record<string, ProjDay>, from: Record<string, ProjDay>) => {
  const out = { ...from, ...into }
  for (const [k, d] of Object.entries(from)) if (into[k]) out[k] = joinDay(into[k], d)
  return out
}

/** A process's record moved onto the one already there: each day, hour and session total once. */
export const mergeProc = (into: ProcRec, from: ProcRec): ProcRec => ({
  at: Math.max(into.at, from.at),
  days: joinDays(into.days, from.days),
  hours: joinDays(into.hours, from.hours),
  sid: into.sid || from.sid,
  run: !into.sid ? from.run : into.sid === from.sid ? joinDay(into.run, from.run) : into.run,
})

// --- sessions the desktop app starts ahead -----------------------------------
//
// The desktop app opens a session ahead in `~/.claude/spares/spare-<id>`, then
// moves it into the folder the person picks. What it counted before the move
// belongs to that folder: the one holding its transcript,
// `~/.claude/projects/<folder, each sign but letters and digits a dash>/<session id>…`.

const SPARE = /^(.*[\\/]\.claude)[\\/]spares[\\/]spare-[^\\/]+[\\/]*$/i

/** A spare folder's `~/.claude`; undefined for any other folder. */
export const spareClaudeDir = (root: string) => SPARE.exec(root)?.[1]

/** The folder's name under `~/.claude/projects`; '' when too long to be kept as is. */
export const transcriptDirName = (root: string) => {
  const name = root.replace(/[^a-zA-Z0-9]/g, '-')
  return name.length <= 200 ? name : ''
}

/** An archive moved onto another: each day with the processes it does not hold yet. */
export const mergeArchives = (into: Archive, from: Archive): Archive => {
  const out: Archive = { days: {} }
  for (const [day, a] of Object.entries(into.days)) {
    const rec = emptyDay()
    addInto(rec, a.rec)
    out.days[day] = { from: [...a.from], rec }
  }
  for (const [day, a] of Object.entries(from.days)) {
    const fresh = a.from.filter(pid => !out.days[day]?.from.includes(pid))
    if (fresh.length === 0) continue
    const t = (out.days[day] ??= { from: [], rec: emptyDay() })
    addInto(t.rec, a.rec)
    t.from.push(...fresh)
  }
  return out
}

/** The first day with something counted: "2026-10-30", '' for none. */
export const firstDay = (days: ReadonlyMap<string, ProjDay>) =>
  [...days].filter(([, d]) => d.usd > 0 || d.open > 0).map(([k]) => k).sort()[0] ?? ''

/**
 * A response's weight for sharing out a rise of the session's cost between
 * requests that ended together: its tokens at the ratios every Claude model
 * prices them at (cache write 1.25×, or 2× for an hour, cache read 0.1×,
 * output 5×). No price: the $ come from the session's own total.
 */
export const stepWeight = (t: {
  input_tokens: number
  cache_creation_input_tokens: number
  cache_read_input_tokens: number
  output_tokens: number
  ephemeral_1h_input_tokens?: number
}) => {
  const long = t.ephemeral_1h_input_tokens ?? 0
  return (
    t.input_tokens +
    1.25 * Math.max(0, t.cache_creation_input_tokens - long) +
    2 * long +
    0.1 * t.cache_read_input_tokens +
    5 * t.output_tokens
  )
}

export { DAY, HOUR, MIN }
