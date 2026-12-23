// Redraws the plan pane that ships with Claude Code (plugin cc-plugin-plan), row by row.
// One row in, one row out, never wider: the pane's own clicks, selection and comments
// count rows, so they stay right. Where its shape is not the one known here, it is left as it is.

export type PlanRun = {
  text: string
  color?: string
  backgroundColor?: string
  bold?: boolean
  strikethrough?: boolean
  isSpinner?: boolean
}
export type PlanRow = { runs: PlanRun[]; line: number; isThread?: boolean }

const C = {
  text: '#b8b8b8',
  strong: '#e4e4e4',
  soft: '#8a8a8a',
  gone: '#6e5a5a',
  thread: '#3d3d3d',
  accent: '#ffc799',
  mint: '#8cc9b8',
  red: '#9f5353',
  lilac: '#a99be0',
} as const

// The change marks of the pane: a line added, changed, removed.
const BARS: Record<string, string> = { '+': C.mint, '~': C.accent, '-': C.red }

const chars = (s: string) => [...s].length
const widthOf = (runs: PlanRun[]) => runs.reduce((n, r) => n + chars(r.text), 0)
const isRemoved = (r: PlanRun) => r.strikethrough === true || r.backgroundColor === 'diffRemoved'
const isAdded = (r: PlanRun) => r.backgroundColor === 'diffAdded'

/** The mark and the bullet a line starts with; null on the rows a long line wraps to. */
const headOf = (row: PlanRow) => {
  const [mark, bullet] = row.runs
  if (!mark || !bullet || bullet.color !== 'inactive' || chars(mark.text) !== 3) return null
  return { mark: mark.text.trim(), bullet: bullet.text }
}

const dressed = (run: PlanRun, mark: string): PlanRun => {
  if (isRemoved(run)) return { text: run.text, color: C.gone, strikethrough: true }
  if (run.color === 'permission') return { text: run.text, color: C.lilac } // inline code
  // The bar says a line is new; within a changed line, only the new words stand out.
  if (isAdded(run) && mark === '~') return { text: run.text, color: C.mint }
  return { text: run.text, color: run.bold ? C.strong : C.text }
}

/** After the title: what the bars mean, with their counts. Empty for a plan that has not changed. */
const legend = (counts: Record<string, number>, room: number): PlanRun[] => {
  const words: [string, string][] = [['+', 'nouvelle'], ['~', 'modifiée'], ['-', 'retirée']]
  const runs = words
    .filter(([mark]) => counts[mark])
    .flatMap(([mark, word]): PlanRun[] => [
      { text: '   ▎', color: BARS[mark] ?? C.soft },
      { text: `${counts[mark]} ${word}${counts[mark]! > 1 ? 's' : ''}`, color: C.soft },
    ])
  return widthOf(runs) <= room ? runs : []
}

export function dressPlan(rows: PlanRow[], width: number): PlanRow[] {
  const heads = rows.map(row => (row.isThread ? null : headOf(row)))
  if (heads.every(head => head === null)) return rows

  const isStep = (i: number) => /^\d+[.)]/.test(heads[i]?.bullet ?? '')
  const isHeading = (i: number) => {
    const words = rows[i]!.runs.slice(2)
    return heads[i]?.bullet === '' && words.length > 0 && words.every(r => r.bold || !r.text.trim())
  }

  // The thread from one step to the next, in the column of the numbers.
  const isLinked = rows.map(() => false)
  for (let i = 0, last = -1; i < rows.length; i += 1) {
    if (rows[i]!.runs.length === 0 || isHeading(i)) last = -1
    else if (isStep(i)) {
      if (last >= 0) isLinked.fill(true, last + 1, i)
      last = i
    }
  }

  const counts: Record<string, number> = { '+': 0, '~': 0, '-': 0 }
  for (const head of heads) if (head && head.mark in counts) counts[head.mark]! += 1

  let mark = ''
  let isTitle = true
  return rows.map((row, i) => {
    if (row.isThread || row.runs.length === 0 || row.runs.some(r => r.isSpinner)) {
      if (row.runs.length === 0) mark = ''
      return row
    }
    const head = heads[i]
    if (head) mark = head.mark
    // No `color: undefined`: a Client's props refuse a missing value.
    const tint = BARS[mark]
    const bar: PlanRun[] = tint ? [{ text: ' ' }, { text: '▎', color: tint }, { text: ' ' }] : [{ text: '   ' }]

    // A wrapped line: the bar and the thread go on.
    if (!head) {
      const [margin, ...rest] = row.runs
      const blank = chars(margin?.text ?? '')
      if (!margin || margin.text.trim() || blank < 3) return { ...row, runs: row.runs.map(r => dressed(r, mark)) }
      const indent: PlanRun[] =
        isLinked[i] && blank > 3
          ? [{ text: '│', color: C.thread }, { text: ' '.repeat(blank - 4) }]
          : [{ text: ' '.repeat(blank - 3) }]
      return { ...row, runs: [...bar, ...indent, ...rest.map(r => dressed(r, mark))] }
    }

    const words = row.runs.slice(2)
    if (isHeading(i)) {
      const name = words.map((r): PlanRun =>
        isRemoved(r) ? dressed(r, mark) : { text: r.text, color: C.accent, ...(isTitle && { bold: true }) },
      )
      if (isTitle) {
        isTitle = false
        return { ...row, runs: [...bar, ...name, ...legend(counts, width - 3 - widthOf(words))] }
      }
      const rule = Math.min(width, 100) - 4 - widthOf(words)
      return { ...row, runs: [...bar, ...name, ...(rule > 4 ? [{ text: ` ${'─'.repeat(rule)}`, color: C.thread }] : [])] }
    }

    const isGone = words.every(r => isRemoved(r) || !r.text.trim())
    const point = head.bullet.replace(/[-*]/, '•')
    const bullet: PlanRun[] = isStep(i)
      ? [{ text: head.bullet.replace(/[.)]/, ' '), color: isGone ? C.gone : C.accent }]
      : isLinked[i] && point.startsWith(' ')
        ? [{ text: '│', color: C.thread }, { text: point.slice(1), color: C.soft }]
        : [{ text: point, color: isGone ? C.gone : C.soft }]
    return { ...row, runs: [...bar, ...bullet, ...words.map(r => dressed(r, mark))] }
  })
}

// The footer's key hints, in French like the rest of the mod.
const HINTS: [string, string][] = [
  ['enter to start', 'entrée pour démarrer'],
  ['to comment', 'commenter'],
  ['to move', 'se déplacer'],
  ['to close', 'fermer'],
  ['esc', 'échap'],
]

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown }

/** The pane's tree, its two surface modules (the page, the footer) handed dressed data. */
export function dressPlanTree(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(dressPlanTree)
  if (node === null || typeof node !== 'object') return node
  const n = node as Node
  if (n.type !== 'Client') return n.children === undefined ? n : { ...n, children: dressPlanTree(n.children) }
  const data = (n.props?.props ?? {}) as { rows?: PlanRow[]; width?: number; hints?: string }
  if (n.props?.key === 'page' && Array.isArray(data.rows)) {
    return { ...n, props: { ...n.props, props: { ...data, rows: dressPlan(data.rows, data.width ?? 80) } } }
  }
  if (n.props?.key === 'footer' && typeof data.hints === 'string') {
    const hints = HINTS.reduce((text, [from, to]) => text.replace(from, to), data.hints)
    return { ...n, props: { ...n.props, props: { ...data, hints } } }
  }
  return n
}
