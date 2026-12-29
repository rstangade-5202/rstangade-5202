import { writeFile } from 'node:fs/promises'

const login = process.env.GITHUB_REPOSITORY_OWNER || 'rstangade-5202'
const query = `query($login: String!, $cursor: String, $first: Boolean!) {
  user(login: $login) {
    contributionsCollection @include(if: $first) {
      totalCommitContributions totalIssueContributions totalPullRequestContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date weekday contributionCount contributionLevel } }
      }
    }
    repositories(first: 50, after: $cursor, ownerAffiliations: [OWNER], privacy: PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        stargazerCount isFork
        languages(first: 100, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name } }
        }
      }
    }
  }
}`

async function activity() {
  const languages = new Map()
  let cursor = null
  let contributions, repositories
  let stars = 0
  do {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { login, cursor, first: !cursor } })
    })
    if (!response.ok) throw Error('GitHub returned ' + response.status)
    const { data, errors } = await response.json()
    if (errors?.length) throw Error(errors.map(error => error.message).join(', '))
    contributions ??= data.user.contributionsCollection
    repositories = data.user.repositories
    for (const repo of repositories.nodes) {
      stars += repo.stargazerCount
      if (repo.isFork) continue
      for (const { node, size } of repo.languages.edges) {
        languages.set(node.name, (languages.get(node.name) || 0) + size)
      }
    }
    cursor = repositories.pageInfo.hasNextPage ? repositories.pageInfo.endCursor : null
  } while (cursor)
  return { contributions, languages, stars, repos: repositories.totalCount }
}

const red = '#f32231'
const white = '#fff5f3'
const muted = '#c9b6b9'
const colors = ['#e9091b', '#fff3ec', '#ff646a', '#8f2636']
const levels = { NONE: '#290c12', FIRST_QUARTILE: '#700816', SECOND_QUARTILE: '#af0b19', THIRD_QUARTILE: '#dd1424', FOURTH_QUARTILE: '#ff4756' }

function text(x, y, value, size = 16, color = white, anchor = 'start') {
  const safe = String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${safe}</text>`
}

function box(x, y, width, height, fill = red, style = '') {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="2" fill="${fill}" style="${style}"/>`
}

function card(title, height, contents) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 ${height}" width="960" height="${height}">
<style>
text{font-family:'DejaVu Sans Mono',Consolas,monospace;font-weight:bold}
@keyframes rise{0%{transform:scaleY(0)}24%,100%{transform:scaleY(1)}}
@keyframes light{0%,100%{opacity:1}50%{opacity:.58}}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<rect width="960" height="${height}" fill="#0d0609" rx="21"/>
${box(32,34,12,12)}${text(56,48,title,21)}
${contents.join('\n')}
</svg>\n`
}

function stats({ contributions, languages, stars, repos }) {
  const values = [contributions.totalCommitContributions, contributions.totalPullRequestContributions,
    contributions.totalIssueContributions, stars, repos]
  const parts = [text(142,47,'log scale',16,muted), box(549,34,12,12), text(574,48,'languages',21)]
  const labels = ['commits','PRs','issues','stars','repos']
  values.forEach((value,i) => {
    const x = 70 + 96*i
    const bars = Math.ceil(10*Math.log1p(value)/Math.log1p(Math.max(1,...values)))
    parts.push(text(x,236,labels[i],15,muted,'middle'), text(x,195-bars*11,value,20,white,'middle'))
    for (let j=0; j<bars; j++) {
      parts.push(box(x-34,195-j*11,68,9,j===bars-1?'#ff525b':'#ca0012','transform-origin:0 206px;animation:rise 9s infinite'))
    }
  })
  const top = [...languages].sort((a,b)=>b[1]-a[1]).slice(0,4)
  const total = top.reduce((sum,entry)=>sum+entry[1],0)
  let bytes = 0
  let cell = 0
  for (const [i,[name,size]] of top.entries()) {
    bytes += size
    const end = Math.round(bytes*100/total)
    const y = 96+i*43
    parts.push(box(750,y-12,12,12,colors[i]),text(772,y,name,14),text(935,y,(end-cell)+'%',14,muted,'end'))
    for (;cell<end;cell++) {
      parts.push(box(550+cell%10*18,73+Math.floor(cell/10)*18,16,16,colors[i],`animation:light 8s ${cell*10}ms infinite`))
    }
  }
  return card('stats',281,parts)
}

function streak(calendar) {
  const parts = []
  let run = 0
  let longest = 0
  const days = calendar.weeks.flatMap(week=>week.contributionDays)
  if (days.length<365) throw Error('Incomplete contribution calendar')
  for (const [index,day] of days.entries()) {
    const week = Math.floor((index+days[0].weekday)/7)
    const x = 32+week*13.7
    if (day.date.endsWith('-01')) {
      const month = new Date(day.date).toLocaleString('en',{month:'short',timeZone:'UTC'})
      parts.push(text(x,87,month,13,muted))
    }
    parts.push(box(x.toFixed(1),100+14*day.weekday,12,12,levels[day.contributionLevel],
      day.contributionCount ? 'animation:light 2s infinite' : ''))
    if (day.contributionCount) run++
    else if (index !== days.length-1) run = 0
    longest = Math.max(longest,run)
  }
  const duration = n => n + (n===1?' day':' days')
  const labels = ['in the last year','current streak','longest streak']
  const values = [calendar.totalContributions,duration(run),duration(longest)]
  values.forEach((value,i)=>parts.push(text(791,48+i*65,value,19,i?white:red),text(791,69+i*65,labels[i],13,muted)))
  return card('streak',232,parts)
}

const snapshot = await activity()
const charts = [stats(snapshot), streak(snapshot.contributions.contributionCalendar)]
await writeFile('assets/stats.svg',charts[0])
await writeFile('assets/streak.svg',charts[1])
