// Saves public GitHub data to profile/data/github.json.
// Uses GITHUB_TOKEN when present; without one it reads the same public data anonymously (lower rate limits).
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const dir = new URL('./', import.meta.url)
const { username } = JSON.parse(await readFile(new URL('config.json', dir), 'utf8'))
const token = process.env.GITHUB_TOKEN
const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'profile-cards',
  ...(token && { Authorization: `Bearer ${token}` }),
}

async function request(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { ...headers, ...options.headers } })
  if (!res.ok) throw new Error(`${res.status} from ${url}`)
  return res
}
const api = async path => (await request(`https://api.github.com/${path}`)).json()

async function calendarFromGraphQL() {
  const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{
    weeks{contributionDays{date contributionCount contributionLevel}}}}}}`
  const res = await request('https://api.github.com/graphql', {
    method: 'POST',
    body: JSON.stringify({ query, variables: { login: username } }),
  })
  const { data, errors } = await res.json()
  if (errors) throw new Error(errors.map(e => e.message).join('; '))
  const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE']
  return data.user.contributionsCollection.contributionCalendar.weeks
    .flatMap(w => w.contributionDays)
    .map(d => ({ date: d.date, count: d.contributionCount, level: levels.indexOf(d.contributionLevel) }))
}

async function calendarFromPage() {
  const html = await (await request(`https://github.com/users/${username}/contributions`, { headers: { Accept: 'text/html' } })).text()
  const counts = new Map()
  for (const [, id, text] of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)</g)) {
    counts.set(id, Number(text.match(/^([\d,]+) contribution/)?.[1].replaceAll(',', '') ?? 0))
  }
  const days = [...html.matchAll(/<td[^>]*data-date="([^"]+)"[^>]*>/g)].map(([tag, date]) => {
    const id = tag.match(/\bid="([^"]+)"/)[1]
    if (!counts.has(id)) throw new Error('The contributions page changed format')
    return { date, count: counts.get(id), level: Number(tag.match(/data-level="(\d)"/)[1]) }
  })
  if (days.length < 300) throw new Error('The contributions page changed format')
  return days.sort((a, b) => a.date.localeCompare(b.date))
}

const user = await api(`users/${username}`)
const repos = []
for (let page = 1; ; page++) {
  const batch = await api(`users/${username}/repos?per_page=100&page=${page}`)
  repos.push(...batch)
  if (batch.length < 100) break
}
const own = repos.filter(r => !r.fork)
const languages = {}
const perRepo = await Promise.all(own.filter(r => r.language).map(r => api(`repos/${r.full_name}/languages`)))
for (const [name, bytes] of perRepo.flatMap(Object.entries)) {
  languages[name] = (languages[name] ?? 0) + bytes
}
const total = async (kind, q) => (await api(`search/${kind}?per_page=1&q=${encodeURIComponent(q)}`)).total_count

const data = {
  fetchedAt: new Date().toISOString(),
  followers: user.followers,
  stats: {
    commits: await total('commits', `author:${username}`),
    prs: await total('issues', `author:${username} type:pr`),
    issues: await total('issues', `author:${username} type:issue`),
    stars: own.reduce((sum, r) => sum + r.stargazers_count, 0),
    repos: user.public_repos,
  },
  repoStars: Object.fromEntries(own.map(r => [r.name, r.stargazers_count])),
  languages,
  calendar: await (token ? calendarFromGraphQL() : calendarFromPage()),
}
await mkdir(new URL('data/', dir), { recursive: true })
await writeFile(new URL('data/github.json', dir), JSON.stringify(data, null, 2))
console.log(`Saved data for ${username}`, data.stats)
