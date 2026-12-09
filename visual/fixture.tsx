import { createRoot } from 'react-dom/client'

import '../src/index.css'

import { Journey, PAGE_COLUMN } from '../src/app.tsx'
import type { JourneyView, Step, SubtreeView } from '../src/kinds.ts'
import shipped from '../src/shipped-kinds.json'
import { Everything } from '../src/view/everything.tsx'
import { Settings } from '../src/view/kindsPanel.tsx'
import { ReadingProvider } from '../src/view/reading.tsx'
import seed from '../seed/sections-one-tree.json'
import { closedBy, reading, row } from '../test/reading.ts'

/*
 * The page `shoot.mjs` photographs: the real `Journey` (title, steps, their cards, gates), the journeys of the spaces
 * under it and Settings › Kinds open, in the real reading context, as wide as the window (which is how a container
 * holds it), drawn from a journey this app ships with (`seed/sections-one-tree.json`) and a tracker reading in the
 * protocol's own shape — long titles, assignees, changes folded under their issues, a note, a gate, other journeys a
 * step can move to. No host, no server, no network. Query:
 *   ?theme=dark   the `dark` class on <html>, as the protocol's `applyTheme` sets it from the host.
 *   ?unfold=1     every fold open: the changes under each issue drawn as cards.
 *   ?editing=1    the first step's editor open.
 * A step's "more", its Move…, Remove and a closed card's "mark why" are the page's own state: the shots press them.
 */

const params = new URLSearchParams(location.search)
const dark = params.get('theme') === 'dark'
document.documentElement.classList.toggle('dark', dark)
document.documentElement.classList.toggle('light', !dark)

/*
 * The seed's `gh#1392`, spelled with its repository, as a project with more than one repository names every reference:
 * the long unbroken token a narrow container has to fit.
 */
const REPO = 'gl:community-platform/web-app'
const short = (ref: string) => ref.replace(/^gh/, REPO)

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
  const changes = index % 3 === 0 ? [`${REPO}!${(change += 1)}`, `${REPO}!${(change += 1)}`] : []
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

/* The project's other journeys, where a step can be moved: titles as long as people write them. */
const others = [
  { slug: 'permissions', title: 'Permissions say what they enforce, in the words of the person who set them' },
  { slug: 'governor', title: 'Practices are the only governor of what an agent may do in a project' },
]

/* The spaces under this one, three deep, each with a journey: what a framed page draws below its own. */
const under = (ids: string[], name: string, depth: number): SubtreeView => ({
  ids,
  name,
  journey: { ...journey, slug: ids.join('-'), title: `${name}: ${seed.title}`, steps: steps.slice(0, 3) },
  children: depth < 3 ? [under([...ids, `${ids.at(-1)}-detail-with-a-long-identifier`], `${name} in detail`, depth + 1)] : [],
})
const subtree: SubtreeView = { ids: [], name: 'Root', journey: null, children: [under(['community-tree-migration'], 'Community tree migration', 1)] }

/* Settings › Kinds, open, with the four kinds this app ships. */
const kinds = { kinds: shipped.kinds, kept: false, trouble: null, changes: [], own: null }

function Fixture() {
  return (
    <ReadingProvider value={{ live, journey, framed: true, unfolded, others, starting: { can: true, busy: null } }}>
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
        <Everything subtree={subtree} />
        <Settings kinds={kinds} journey={journey} />
      </div>
    </ReadingProvider>
  )
}

createRoot(document.getElementById('root')!).render(<Fixture />)
