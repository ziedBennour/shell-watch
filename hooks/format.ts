// Colors and wording shared by the pane's sections.

// Vesper (the VS Code theme in use): near-black, white and greys,
// a peach accent, mint for success, soft red for errors.
export const C = {
  base: '#101010', // editor.background
  card: '#161616', // tab.activeBackground
  term: '#0a0a0a',
  track: '#343434', // scrollbarSlider.hoverBackground
  text: '#ffffff', // editor.foreground
  textSoft: '#c4c4c4', // titles of shells that succeeded
  sub: '#a0a0a0', // sideBarTitle.foreground
  dim: '#707070',
  accent: '#ffc799', // focusBorder, button.background
  mint: '#629f8f', // Vesper's #99FFE4, muted 40% toward the background
  red: '#9f5353', // Vesper's #FF8080, muted 40% toward the background
  orange: '#ff7300',
  lilac: '#a99be0', // the effort, apart from the folder (accent) and the model (mint)
} as const

export const two = (n: number) => String(n).padStart(2, '0')

export const fmtDur = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m${two(s % 60)}`
  return `${Math.floor(m / 60)}h${two(m % 60)}`
}

export const clockHM = (ms: number) => {
  const d = new Date(ms)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

/** claude-opus-5-5 → "Opus 5.5", claude-sonnet-4-5[1m] → "Sonnet 4.5 (1M)" */
export const prettyModel = (id: string) => {
  const isLong = /\[1m\]/i.test(id)
  const base = id.replace(/\[.*?\]/g, '').trim()
  const m = /claude-([a-z]+)-(\d+)(?:-(\d{1,2})(?!\d))?/i.exec(base)
  const family = m?.[1] ?? ''
  const name = m
    ? `${family.charAt(0).toUpperCase()}${family.slice(1)} ${m[2] ?? ''}${m[3] ? `.${m[3]}` : ''}`
    : base.charAt(0).toUpperCase() + base.slice(1)
  return isLong ? `${name} (1M)` : name
}

export const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, Math.max(1, n - 1))}…` : t)
