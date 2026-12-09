import { createRoot } from 'react-dom/client'

import '../src/index.css'

import { Journey, PAGE_COLUMN } from '../src/app.tsx'
import type { JourneyView, Step } from '../src/kinds.ts'
import { ReadingProvider } from '../src/view/reading.tsx'
import seed from '../seed/sections-one-tree.json'
import { closedBy, reading, row } from '../test/reading.ts'

/*
 * The page `shoot.mjs` photographs: the real `Journey` (title, steps, their cards, gates) in the real reading
 * context, as wide as the window (which is how a container holds it), drawn from a journey this app ships with
 * (`seed/sections-one-tree.json`) and a tracker reading in the protocol's own shape — long titles, assignees, changes
 * folded under their issues, a note, a gate. No host, no server, no network. Query:
 *   ?theme=dark   the `dark` class on <html>, as the protocol's `applyTheme` sets it from the host.
 *   ?unfold=1     every fold open: the changes under each issue drawn as cards.
 *   ?editing=1    the first step's editor open.
 * A step's "more" is the page's own state: the shot presses it.
 */

const params = new URLSearchParams(location.search)
const dark = params.get('theme') === 'dark'
document.documentElement.classList.toggle('dark', dark)
document.documentElement.classList.toggle('light', !dark)

/** The seed's `gh#1392`, as a GitLab-style `#1392`: a spelling `readTrackerRef` reads without a repository. */
const short = (ref: string) => ref.replace(/^gh/, '')

const TITLES = [
  'Move every page of a community into the one tree table, with the permissions it derives from its parent',
  'Migrate the communities that still keep their pages in the old flat list',
  'A page whose permission is derived from a parent nobody can see',
  'Built-in pages moved under a community keep behaving as if they lived at the root',
  'Free pages can hold sub-pages to any depth',
  'Remove the hardcoded exceptions for the dashboard, the inbox and the settings pages from the dispatcher',
  'The breadcrumb, the sidebar and the page title read the tree instead of the route table',
  'Operational built-ins (status, audit log, exports) leave the tree and get a route of their own',
]
const PEOPLE = [['ada'], ['grace', 'linus'], [], ['margaret.hamilton.from-the-apollo-guidance-team']]

const steps: Step[] = seed.steps.map((one, index) => ({
  title: one.title,
  body: one.body,
  refs: one.refs.map(short),
  notes: index === 1 ? ['Needs the migration script reviewed by operations before it runs on production'] : [],
  ...(index === 2 ? { blockedBy: ['access'] } : {}),
}))

const refs = steps.flatMap((step) => step.refs)
let change = 2000
const rows = refs.flatMap((ref, index) => {
  const changes = index % 3 === 0 ? [`!${(change += 1)}`, `!${(change += 1)}`] : []
  return [
    row(ref, {
      state: index % 4 === 3 ? 'closed' : 'open',
      title: TITLES[index % TITLES.length]!,
      assignees: PEOPLE[index % PEOPLE.length]!,
      links: closedBy(...changes),
    }),
    ...changes.map((one, n) => row(one, { state: n === 0 ? 'merged' : 'open', title: `${TITLES[index % TITLES.length]!} — part ${n + 1}` })),
  ]
})

const journey: JourneyView = {
  slug: seed.slug,
  title: seed.title,
  lede: seed.lede,
  callout: seed.callout,
  written: seed.written,
  plan: 'stored',
  steps,
  blockedBy: Object.fromEntries(Object.entries(seed.blockedBy).map(([ref, by]) => [short(ref), by.map(short)])),
  gates: [
    {
      id: 'access',
      kind: 'access',
      title: 'Production database credentials for the migration',
      owner: 'operations',
      note: 'Asked in the infrastructure channel; the person who holds them is away until the end of the month.',
      state: 'open',
    },
  ],
}

const live = reading(rows)
const unfolded = params.get('unfold') === '1' ? refs : []

function Fixture() {
  return (
    <ReadingProvider value={{ live, journey, framed: true, unfolded, starting: { can: true, busy: null } }}>
      <div data-kehikot-page className={PAGE_COLUMN}>
        <Journey
          journey={journey}
          live={live}
          editing={params.get('editing') === '1' ? 0 : -1}
          adding={false}
          addingFor={null}
          selection={[]}
          parts={[]}
          projectPath="/work/thesis"
          framed
          reading={false}
          footed={false}
        />
      </div>
    </ReadingProvider>
  )
}

createRoot(document.getElementById('root')!).render(<Fixture />)
