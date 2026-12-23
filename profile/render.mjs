// Draws every card in light and dark into profile/cards/, then writes README.md and profile/preview.html.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import * as simpleIcons from 'simple-icons'
import subsetFont from 'subset-font'

const dir = new URL('./', import.meta.url)
const config = JSON.parse(await readFile(new URL('config.json', dir), 'utf8'))
const fetched = await readFile(new URL('data/github.json', dir), 'utf8').then(JSON.parse, err => {
  if (err.code !== 'ENOENT') throw err
  return null
})
const data = fetched ?? sampleData()
const isSample = !fetched

const THEMES = {
  light: { card: '#EFF5FD', tile: '#E3EDFA', border: '#C9DAF0', text: '#0A1526', muted: '#556983', accent: '#1463E1', shades: ['#DDE8F5', '#B5D3FA', '#74AAF2', '#1463E1', '#0B3A94'] },
  dark: { card: '#080E1A', tile: '#0E1828', border: '#1A2A42', text: '#EFF5FD', muted: '#8B9DB8', accent: '#3B8BFF', shades: ['#0F1C30', '#0D2F66', '#1249A3', '#1F6FEB', '#6CB0FF'] },
}
const LANGUAGE_COLORS = { C: '#8A8A8A', 'C++': '#F34B7D', Python: '#3572A5', TypeScript: '#3178C6', JavaScript: '#E8C62A', HTML: '#E34C26', CSS: '#8A5CC7', Vue: '#41B883', Go: '#00ADD8', Kotlin: '#A97BFF', 'Jupyter Notebook': '#DA5B0B', Dockerfile: '#5B8296', Other: '#8B9DB8' }
const LOOP = 14

// ---------- helpers ----------
const n = v => String(Math.round(v * 100) / 100)
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const rect = (x, y, size, fill, extra = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" rx="${n(size * 0.16)}" fill="${fill}"${extra}/>`
const text = (x, y, size, fill, str, { bold, anchor, extra = '' } = {}) =>
  `<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${fill}"${bold ? ' font-weight="700"' : ''}${anchor ? ` text-anchor="${anchor}"` : ''}${extra}>${esc(str)}</text>`
const anim = (name, delay) => ` class="${name}" style="animation-delay:${n(delay)}s"`
const group = (name, delay, body) => `<g${anim(name, delay)}>${body}</g>`
const squarePath = (x, y, s) => `M${n(x)} ${n(y)}h${n(s)}v${n(s)}h${n(-s)}z`
const heading = (t, title, command, w) =>
  rect(38, 37, 12, t.accent) + text(60, 49, 19, t.text, title, { bold: true }) +
  text(60 + title.length * 11.4 + 14, 49, 16, t.muted, command)
const sampleLabel = (t, w) => isSample ? text(w - 38, 49, 15, t.muted, 'Sample data', { anchor: 'end' }) : ''

function random(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let r = Math.imul(a ^ (a >>> 15), 1 | a)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}
function mix(a, b, amount) {
  const ch = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return '#' + [0, 1, 2].map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * amount).toString(16).padStart(2, '0')).join('')
}
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const parseDay = s => new Date(`${s}T00:00:00Z`)
const formatDay = s => parseDay(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

// Every animation ends each loop cleared, and rests on the finished card when motion is off.
const CSS = `text{font-family:JBM,ui-monospace,monospace;white-space:pre}
.pop,.fade,.drop,.flip,.draw,.early,.sweep,.blink{animation:${LOOP}s linear infinite both}
.pop,.drop,.flip,.draw{transform-box:fill-box;transform-origin:center}
.pop{animation-name:pop}.fade{animation-name:fade}.drop{animation-name:drop}.flip{animation-name:flip}
.draw{animation-name:draw;transform-origin:top}.early{animation-name:early;opacity:0}.sweep{animation-name:sweep;opacity:0}
@keyframes pop{0%{opacity:0;transform:scale(.2)}2%{opacity:1;transform:scale(1.12)}3%,84%{opacity:1;transform:none}87%,100%{opacity:0;transform:scale(.2)}}
@keyframes fade{0%{opacity:0}3%,84%{opacity:1}87%,100%{opacity:0}}
@keyframes drop{0%{opacity:0;transform:translateY(-60px)}2.5%{opacity:1;transform:translateY(3px)}3.5%,84%{opacity:1;transform:none}87%,100%{opacity:0;transform:none}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}3%,84%{opacity:1;transform:none}87%,100%{opacity:0;transform:scaleX(0)}}
@keyframes draw{0%{opacity:1;transform:scaleY(0)}12%,84%{opacity:1;transform:none}87%{opacity:0;transform:none}100%{opacity:0;transform:scaleY(0)}}
@keyframes early{0%{opacity:0}2%,12%{opacity:1}16%,100%{opacity:0}}
@keyframes sweep{0%{opacity:0}1.5%{opacity:.55}4%,100%{opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`

const fonts = {}
for (const weight of [400, 700]) {
  fonts[weight] = await readFile(new URL(`../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${weight}-normal.woff2`, dir))
}
async function fontFaces(body) {
  const letters = { 400: '', 700: '' }
  for (const [, attrs, str] of body.matchAll(/<text([^>]*)>([^<]*)</g)) {
    letters[attrs.includes('font-weight="700"') ? 700 : 400] += str.replace(/&(amp|lt|gt|quot);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[e])
  }
  const faces = await Promise.all(Object.entries(letters).filter(([, s]) => s).map(async ([weight, s]) => {
    const font = await subsetFont(fonts[weight], [...new Set(s)].sort().join(''), { targetFormat: 'woff2' })
    return `@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${font.toString('base64')}) format("woff2")}`
  }))
  return faces.join('\n')
}

// ---------- header ----------
const PIXELS = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01111 10000 10000 10000 10000 10000 01111',
  D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01111 10000 10000 10011 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '11111 00100 00100 00100 00100 00100 11111',
  J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 11011 10001', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111', ' ': '00000 00000 00000 00000 00000 00000 00000',
}
const GRID = 40
async function readFace() {
  const { file, crop, outline } = config.photo
  const { x, y, size } = crop
  const photo = sharp(await readFile(new URL(file, dir))).extract({ left: x, top: y, width: size, height: size })
  const gray = await photo.resize(GRID, GRID, { kernel: 'lanczos3' }).grayscale().sharpen({ sigma: 1 }).raw().toBuffer({ resolveWithObject: true })
  let inside = new Array(GRID * GRID).fill(true)
  if (outline) {
    const points = outline.map(([px, py]) => `${px - x},${py - y}`).join(' ')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%"/><polygon points="${points}" fill="#fff"/></svg>`
    const mask = await sharp(Buffer.from(svg)).resize(GRID, GRID).grayscale().raw().toBuffer({ resolveWithObject: true })
    inside = inside.map((_, i) => mask.data[i * mask.info.channels] > 127)
  }
  const value = i => gray.data[i * gray.info.channels]
  const sorted = inside.flatMap((on, i) => (on ? [value(i)] : [])).sort((a, b) => a - b)
  const lo = sorted[Math.floor(sorted.length * 0.03)]
  const hi = sorted[Math.floor(sorted.length * 0.97)]
  // Blend plain brightness with rank, so a face in shadow still uses all seven shades.
  const tone = v => {
    const linear = Math.max(0, Math.min(1, (v - lo) / (hi - lo)))
    const rank = sorted.findIndex(other => other >= v) / sorted.length
    return linear * 0.65 + rank * 0.35
  }
  return inside.map((on, i) => (on ? Math.min(6, Math.floor(tone(value(i)) * 7)) : null))
}
const face = await readFace()

function header(t, mode) {
  const ramp = mode === 'dark'
    ? ['#0D2347', t.shades[1], '#103D85', t.shades[2], '#175CC8', t.shades[3], '#9CCBFF']
    : [t.shades[4], '#104FBB', t.shades[3], '#4487EA', t.shades[2], '#8FBBF5', '#A5C9F8']
  const cell = 9.2, left = 46, top = 26
  const at = i => [left + (i % GRID) * cell, top + Math.floor(i / GRID) * cell]
  const empty = `<path fill="${t.shades[0]}" d="${face.map((_, i) => squarePath(...at(i), 7.8)).join('')}"/>`
  // Squares share a delay per small group, so 1,600 squares need only a few hundred animated shapes.
  const rand = random(7)
  const buckets = new Map()
  face.forEach((shade, i) => {
    if (shade === null) return
    const delay = Math.round((Math.floor(i / GRID) / GRID * 1.8 + rand() * 0.6) * 12) / 12
    const key = `${delay}|${shade}`
    buckets.set(key, (buckets.get(key) ?? '') + squarePath(...at(i), 7.8))
  })
  const portrait = [...buckets].map(([key, d]) => {
    const [delay, shade] = key.split('|')
    return `<path fill="${ramp[shade]}" d="${d}"${anim('fade', Number(delay))}/>`
  }).join('')

  const letters = [...config.name.toUpperCase()].map(ch => {
    if (!PIXELS[ch]) throw new Error(`No pixel letter for "${ch}"`)
    return PIXELS[ch].split(' ')
  })
  const cols = letters.length * 6 + 3, rows = 9
  const step = Math.min(752 / cols, 28), size = step * 0.88
  const x0 = 474, y0 = 32
  const levels = random(42)
  let base = '', early = '', name = '', sweep = ''
  for (let c = 0; c < cols; c++) {
    let noise = '', shine = ''
    for (let r = 0; r < rows; r++) {
      const x = x0 + c * step, y = y0 + r * step
      const level = Math.max(0, Math.floor(levels() * 7) - 2)
      base += rect(x, y, size, t.shades[0])
      if (level) noise += rect(x, y, size, t.shades[Math.min(level, 4)])
      const letter = letters[Math.floor((c - 2) / 6)]
      if (letter?.[r - 1]?.[(c - 2) % 6] === '1') {
        name += rect(x, y, size, t.shades[3], anim('pop', 1.9 + c * 0.05 + r * 0.015))
        shine += rect(x, y, size, '#fff')
      }
    }
    early += group('early', c * 0.03, noise)
    if (shine) sweep += group('sweep', 5 + c * 0.045, shine)
  }
  const y = y0 + rows * step + 46
  return empty + portrait + base + early + name + sweep +
    group('fade', 2.6, text(x0, y, 21, t.text, config.role, { bold: true })) +
    group('fade', 2.9, rect(x0, y + 23, 10, t.accent) + text(x0 + 20, y + 33, 16.5, t.muted, config.location))
}

// ---------- about ----------
function about(t) {
  const x = 56, first = 98, gap = 46
  const items = config.about
  const line = `<rect x="${x - 1.5}" y="${first - 12}" width="3" height="${(items.length - 1) * gap + 12}" fill="${t.accent}"${anim('draw', 0.2)}/>`
  return heading(t, 'about', 'git log --graph') + line + items.map((item, i) => {
    const y = first + i * gap, delay = 0.3 + i * 0.32
    const hash = createHash('sha1').update(item.message).digest('hex').slice(0, 7)
    const head = i === 0 ? '(HEAD -> main) ' : ''
    const dot = i === 0
      ? `<rect x="${x - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${t.card}" stroke="${t.accent}" stroke-width="3"${anim('pop', delay)}/>`
      : `<rect x="${x - 8}" y="${y - 8}" width="16" height="16" rx="3" fill="${t.accent}"${anim('pop', delay)}/>`
    const start = 90 + 8 * 10.2
    return dot + group('fade', delay + 0.1,
      text(90, y + 6, 17, t.muted, hash) +
      (head && text(start, y + 6, 17, t.accent, head.trim(), { bold: true })) +
      text(start + head.length * 10.2, y + 6, 17, t.text, item.message) +
      text(1242, y + 6, 16, t.muted, item.date, { anchor: 'end' }))
  }).join('')
}

// ---------- icons ----------
const bySlug = new Map(Object.values(simpleIcons).map(icon => [icon.slug, icon]))
const DRAWN = {
  linkedin: { hex: '0A66C2', path: 'M3 1h18a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zM4.6 9.4v10h3v-10zM6.1 4.6a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5zM9.6 9.4v10h3v-5.2c0-1.5.7-2.3 1.9-2.3s1.8.8 1.8 2.3v5.2h3v-5.8c0-2.8-1.5-4.4-3.8-4.4-1.4 0-2.4.6-2.9 1.6V9.4z', evenodd: true },
  seaborn: { hex: '4C8CB5', line: 'M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21zM2.5 15c3-7 5-7 7.500-2.500s4.500 3 6-1 3-4 5.500-1.500M4 18.500c4-3 6-2.500 8.500-.5s5 1.500 7.500-1' },
  portfolio: { hex: '1F6FEB', line: 'M12 1.500a10.500 10.500 0 1 0 0 21 10.500 10.500 0 0 0 0-21zM1.500 12h21M12 1.500c-6 6-6 15 0 21M12 1.500c6 6 6 15 0 21' },
}
function icon(t, slug, x, y, size) {
  const logo = DRAWN[slug] ?? bySlug.get(slug)
  if (!logo) throw new Error(`No icon called "${slug}"`)
  const color = contrast(`#${logo.hex}`, t.tile) < 2 ? t.text : `#${logo.hex}`
  const paint = logo.line ? `fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round"` : `fill="${color}"${logo.evenodd ? ' fill-rule="evenodd"' : ''}`
  return `<path transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24 * 100) / 100})" d="${logo.line ?? logo.path}" ${paint}/>`
}

// ---------- stack ----------
const stackHeight = 74 + Math.ceil(config.stack.length / 8) * 146 + 14
function stack(t) {
  const size = 134, step = 146, x0 = (1280 - (8 * step - 12)) / 2
  return heading(t, 'stack', `ls ~/stack | wc -l  ${config.stack.length}`) + config.stack.map((tool, i) => {
    const x = x0 + (i % 8) * step, y = 76 + Math.floor(i / 8) * step
    return group('flip', 0.1 + i * 0.09,
      `<rect x="${n(x)}" y="${y}" width="${size}" height="${size}" rx="12" fill="${t.tile}" stroke="${t.border}"/>` +
      icon(t, tool.icon, x + size / 2 - 23, y + 26, 46) +
      text(x + size / 2, y + 108, 15.5, t.text, tool.name, { bold: true, anchor: 'middle' }))
  }).join('')
}

// ---------- stats ----------
function stats(t) {
  const entries = [['commits', 'commits'], ['prs', 'PRs'], ['issues', 'issues'], ['stars', 'stars'], ['repos', 'repos']]
  const max = Math.max(1, ...entries.map(([key]) => data.stats[key]))
  const floor = 358, block = 21, step = 24, width = 84, x0 = 45, gap = 114
  return heading(t, 'stats', 'log scale') + sampleLabel(t, 630) + entries.map(([key, label], i) => {
    const value = data.stats[key]
    const blocks = value ? Math.max(1, Math.round(10 * Math.log(value + 1) / Math.log(max + 1))) : 0
    const x = x0 + i * gap, mid = x + width / 2
    let out = ''
    for (let b = 0; b < blocks; b++) {
      const fill = t.shades[Math.min(4, 1 + Math.floor(b / 10 * 4))]
      out += `<rect x="${x}" y="${floor - (b + 1) * step}" width="${width}" height="${block}" rx="4" fill="${fill}"${anim('drop', 0.2 + i * 0.18 + b * 0.12)}/>`
    }
    return out + group('fade', 0.5 + i * 0.18 + blocks * 0.12, text(mid, floor - blocks * step - 12, 22, t.text, value.toLocaleString('en-US'), { bold: true, anchor: 'middle' })) +
      text(mid, floor + 30, 16.5, t.muted, label, { anchor: 'middle' })
  }).join('')
}

// ---------- languages ----------
function languageShares() {
  const all = Object.entries(data.languages).filter(([name]) => !config.excludeLanguages.includes(name)).sort((a, b) => b[1] - a[1])
  const top = all.length > 7 ? [...all.slice(0, 6), ['Other', all.slice(6).reduce((s, [, b]) => s + b, 0)]] : all
  const total = top.reduce((s, [, b]) => s + b, 0) || 1
  const shares = top.map(([name, bytes]) => ({ name, exact: bytes / total * 100, count: Math.floor(bytes / total * 100) }))
  const missing = 100 - shares.reduce((s, l) => s + l.count, 0)
  shares.toSorted((a, b) => (b.exact - b.count) - (a.exact - a.count)).slice(0, top.length ? missing : 0).forEach(l => l.count++)
  return shares
}
const shares = languageShares()
const languageColor = name => LANGUAGE_COLORS[name] ?? '#8B9DB8'
function languages(t) {
  const squares = shares.flatMap(l => Array(l.count).fill(languageColor(l.name)))
  const step = 29, x0 = 40, y0 = 82
  const grid = squares.map((color, i) => rect(x0 + (i % 10) * step, y0 + Math.floor(i / 10) * step, 25, color, anim('pop', 0.2 + i * 0.024))).join('')
  const legend = shares.map((l, i) => {
    const y = 98 + i * 38
    return group('fade', 0.6 + i * 0.28, rect(362, y - 12, 14, languageColor(l.name)) + text(388, y, 17, t.text, l.name) + text(590, y, 17, t.muted, `${l.count}%`, { anchor: 'end' }))
  }).join('')
  const note = config.excludeLanguages.length ? text(40, 398, 14.5, t.muted, `1 square = 1%, without ${config.excludeLanguages.join(', ')}`) : text(40, 398, 14.5, t.muted, '1 square = 1%')
  return heading(t, 'languages', 'by size') + sampleLabel(t, 630) + grid + legend + note
}

// ---------- streak ----------
function findStreaks(days) {
  let longest = { start: 0, length: 0 }, start = 0, run = 0
  days.forEach((d, i) => {
    if (!d.count) { run = 0; return }
    if (!run) start = i
    if (++run > longest.length) longest = { start, length: run }
  })
  // Today may still be empty, so a streak that reached yesterday counts as current.
  let end = days.length - 1
  if (end >= 0 && !days[end].count) end--
  let from = end
  while (from >= 0 && days[from].count) from--
  return { longest, current: { start: from + 1, length: end - from } }
}
const streaks = findStreaks(data.calendar)
const totalContributions = data.calendar.reduce((s, d) => s + d.count, 0)
const plural = (count, word) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`
function streak(t) {
  const days = data.calendar
  const step = 16.6, size = 14, x0 = 40, y0 = 112
  const offset = parseDay(days[0].date).getUTCDay()
  const place = i => [x0 + Math.floor((i + offset) / 7) * step, y0 + ((i + offset) % 7) * step]
  const columns = new Map()
  let months = '', lastLabel = -100
  days.forEach((d, i) => {
    const [x, y] = place(i)
    columns.set(x, (columns.get(x) ?? '') + rect(x, y, size, t.shades[d.level]))
    if (d.date.endsWith('-01') && x - lastLabel > 40 && x < 890) {
      months += text(x, y0 - 14, 14.5, t.muted, parseDay(d.date).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }))
      lastLabel = x
    }
  })
  const graph = [...columns].map(([, body], i) => group('fade', i * 0.03, body)).join('')
  const { longest, current } = streaks
  const pace = Math.min(0.14, 2 / Math.max(1, longest.length))
  let lit = ''
  for (let i = 0; i < longest.length; i++) {
    const [x, y] = place(longest.start + i)
    lit += rect(x, y, size, t.accent, ` stroke="${t.text}" stroke-width="2"${anim('pop', 2 + i * pace)}`)
  }
  const range = s => s.length ? `${formatDay(days[s.start].date)} - ${formatDay(days[s.start + s.length - 1].date)}` : 'none right now'
  const side = [
    [totalContributions.toLocaleString('en-US'), 'contributions', 'in the last year'],
    [plural(current.length, 'day'), 'current streak', range(current)],
    [plural(longest.length, 'day'), 'longest streak', range(longest)],
  ].map(([value, label, detail], i) => {
    const y = 96 + i * 72
    return group('fade', 1 + i * 0.4, text(944, y, 26, i === 2 ? t.accent : t.text, value, { bold: true }) + text(944, y + 24, 15.5, t.muted, `${label}, ${detail}`))
  }).join('')
  const key = rect(x0, 249, size, t.accent, ` stroke="${t.text}" stroke-width="2"`) + text(x0 + 24, 261, 14.5, t.muted, 'longest streak')
  return heading(t, 'streak', 'the last year') + sampleLabel(t, 1280) + months + graph + lit + side + key
}

// ---------- projects, links, footer ----------
function wrap(str, width) {
  const lines = ['']
  for (const word of str.split(' ')) {
    if ((lines.at(-1) + word).length >= width) lines.push('')
    lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + word
  }
  return lines
}
const projectsHeading = t => heading(t, 'projects', `ls ~/projects | head -${config.projects.length}`)
const project = (item, index) => t => {
  const stars = isSample ? 0 : data.repoStars[item.repo] ?? 0
  let x = 60 + item.language.length * 9.9 + 26
  const tags = item.tags.map((tag, i) => {
    const w = tag.length * 9 + 22
    const out = group('pop', 1 + index * 0.15 + i * 0.15, `<rect x="${n(x)}" y="153" width="${n(w)}" height="30" rx="6" fill="${t.shades[0]}"/>` + text(x + w / 2, 173, 15, t.text, tag, { anchor: 'middle' }))
    x += w + 10
    return out
  }).join('')
  return rect(38, 38, 12, t.accent, anim('pop', 0.1 + index * 0.15)) +
    group('fade', 0.2 + index * 0.15, text(62, 51, 21, t.text, item.repo, { bold: true }) +
      (stars ? text(592, 51, 16, t.muted, plural(stars, 'star'), { anchor: 'end' }) : '')) +
    group('fade', 0.5 + index * 0.15, wrap(item.description, 54).map((line, i) => text(38, 92 + i * 25, 17, t.muted, line)).join('')) +
    group('fade', 0.8 + index * 0.15, rect(38, 161, 14, languageColor(item.language)) + text(60, 174, 16.5, t.text, item.language)) + tags
}
const link = (item, index) => t => {
  const w = item.name.length * 12 + 42, x = (300 - w) / 2
  return group('pop', 0.2 + index * 0.25, icon(t, item.icon, x, 27, 30)) +
    group('fade', 0.5 + index * 0.25, text(x + 42, 49, 20, t.text, item.name, { bold: true }))
}
function footer(t) {
  const count = 52, step = 23.2
  let bar = '', slots = ''
  for (let i = 0; i < count; i++) {
    slots += rect(38 + i * step, 72, 19, t.shades[0])
    bar += rect(38 + i * step, 72, 19, t.shades[Math.min(4, 1 + Math.floor(i / count * 4))], anim('pop', 0.6 + i * 0.04))
  }
  return text(38, 48, 18, t.accent, '$', { bold: true }) + text(60, 48, 18, t.text, 'git push origin main', { bold: true }) +
    slots + bar + group('fade', 2.8, text(38, 128, 17, t.muted, 'Everything up-to-date'))
}

// ---------- output ----------
const s = data.stats
const cards = [
  { id: 'header', w: 1280, h: 420, draw: header, alt: `${config.fullName}. ${config.role}. ${config.location}.` },
  { id: 'about', w: 1280, h: 98 + config.about.length * 46, draw: about, alt: `About: ${config.about.map(a => `${a.message} (${a.date})`).join('; ')}.` },
  { id: 'stack', w: 1280, h: stackHeight, draw: stack, alt: `Stack: ${config.stack.map(x => x.name).join(', ')}.` },
  { id: 'stats', w: 630, h: 420, draw: stats, width: 49, alt: `Stats: ${plural(s.commits, 'commit')}, ${plural(s.prs, 'pull request')}, ${plural(s.issues, 'issue')}, ${plural(s.stars, 'star')}, ${plural(s.repos, 'repo')}.` },
  { id: 'languages', w: 630, h: 420, draw: languages, width: 49, alt: `Languages: ${shares.map(l => `${l.name} ${l.count}%`).join(', ')}.` },
  { id: 'streak', w: 1280, h: 292, draw: streak, alt: `${plural(totalContributions, 'contribution')} in the last year. Current streak ${plural(streaks.current.length, 'day')}, longest streak ${plural(streaks.longest.length, 'day')}.` },
  { id: 'projects', w: 1280, h: 80, draw: projectsHeading, alt: 'Projects' },
  ...config.projects.map((p, i) => ({ id: `project-${i + 1}`, w: 630, h: 214, draw: project(p, i), width: 49, href: `https://github.com/${config.username}/${p.repo}`, alt: `${p.repo}: ${p.description} ${p.language}.` })),
  ...config.links.map((l, i) => ({ id: `link-${i + 1}`, w: 300, h: 84, draw: link(l, i), width: 23, href: l.url, alt: l.name })),
  { id: 'footer', w: 1280, h: 154, draw: footer, alt: 'git push origin main. Everything up-to-date.' },
]
await mkdir(new URL('cards/', dir), { recursive: true })
await Promise.all(cards.flatMap(card => Object.entries(THEMES).map(async ([mode, t]) => {
  const body = card.draw(t, mode)
  const label = isSample && ['stats', 'languages', 'streak'].includes(card.id) ? `Sample data. ${card.alt}` : card.alt
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${card.w} ${card.h}" width="${card.w}" height="${card.h}" role="img" aria-label="${esc(label)}">
<style>${await fontFaces(body)}
${CSS}</style>
<rect x="1" y="1" width="${card.w - 2}" height="${card.h - 2}" rx="18" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>
${body}
</svg>
`
  await writeFile(new URL(`cards/${card.id}-${mode}.svg`, dir), svg)
  // The README adds this to the image address, so a changed card is never served from an old cache.
  card[mode] = createHash('sha1').update(svg).digest('hex').slice(0, 8)
})))

const rows = []
for (const card of cards) {
  const last = rows.at(-1)
  const used = last?.reduce((sum, c) => sum + c.width, 0)
  if (card.width && last?.[0].width === card.width && used + card.width <= 100) last.push(card)
  else rows.push([card])
}
const wrapLink = (card, html) => (card.href ? `<a href="${esc(card.href)}">${html}</a>` : html)
const readme = rows.map(row => `<p align="center">\n${row.map(card => '  ' + wrapLink(card,
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${card.id}-dark.svg?v=${card.dark}"><img src="profile/cards/${card.id}-light.svg?v=${card.light}" width="${card.width ?? 100}%" alt="${esc(card.alt)}"></picture>`)).join('\n')}\n</p>`).join('\n\n')
await writeFile(new URL('../README.md', dir), `<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->\n\n${readme}\n`)

const preview = mode => `<section class="${mode}"><h2>${mode}</h2><article>${rows.map(row => `<p align="center">${row.map(card => wrapLink(card, `<img src="cards/${card.id}-${mode}.svg" width="${card.width ?? 100}%" alt="${esc(card.alt)}">`)).join('\n')}</p>`).join('')}</article></section>`
await writeFile(new URL('preview.html', dir), `<!doctype html><meta charset="utf-8"><title>Profile preview</title><style>
body{margin:0;font:16px/1.5 system-ui}section{padding:24px}article{width:846px;margin:auto}h2{width:846px;margin:0 auto 16px;font-size:14px}p{margin:0 0 16px}img{max-width:100%;vertical-align:middle}
.dark{background:#0d1117;color:#f0f6fc}.light{background:#fff;color:#1f2328}</style>${preview('dark')}${preview('light')}`)
console.log(`Drew ${cards.length} cards twice${isSample ? ' with sample data' : ''}.`)

function sampleData() {
  const rand = random(1)
  const today = Date.now()
  const calendar = Array.from({ length: 365 }, (_, i) => {
    const level = Math.max(0, Math.floor(rand() * 7) - 2)
    return { date: new Date(today - (364 - i) * 864e5).toISOString().slice(0, 10), count: level * 2, level }
  })
  return { stats: { commits: 420, prs: 24, issues: 12, stars: 36, repos: 18 }, repoStars: {}, languages: { TypeScript: 40, Python: 30, C: 20, HTML: 10 }, calendar }
}
