import { nameOfPart } from '../journeys.ts'
import type { JourneyView, SubtreeView } from '../kinds.ts'
import { NOT_MOVED_SAID, STILL_FLAT_SAID } from '../flat.ts'

/** What the page says above the journeys of the spaces under the one open. */
export const EVERYTHING_SAID =
  'Under this space: the journey of every space below it, nested like the tree. Read-only here; to edit one, go into its space.'

/**
 * The journeys of every space under the one the canvas stands in, nested like the tree of spaces, at any depth.
 * Root's is every journey of the project. The open space's own journey is drawn above this, editable; these are
 * read-only, because a journey is edited in its own space (a new step asks the host about THAT space's parts, and
 * the tracker states beside a step are read for one journey's refs).
 *
 * ONE recursive component (`SpaceJourneys`): a space's heading at its depth under the open space, its journey,
 * then its children the same way. Nothing here has a branch for Root, the top level or any depth.
 *
 * References are drawn as plain names, not links: links come from a tracker reading, and none is asked for a
 * whole subtree at once.
 */
export function Everything({ subtree, onTree = true }: { subtree: SubtreeView | null; onTree?: boolean }) {
  if (subtree !== null && subtree.children.length === 0) return null
  /* A project still in the old flat layout: why a space has no journey is said once, each such space says it briefly. */
  const flat = !onTree && subtree !== null && subtree.children.some(withoutJourney)
  return (
    <section data-everything className="mt-4 grid gap-4">
      <p className="text-[0.82rem] leading-6 text-muted-foreground">{EVERYTHING_SAID}</p>
      {flat && (
        <p data-still-flat className="text-[0.82rem] leading-6 text-muted-foreground">
          {STILL_FLAT_SAID}
        </p>
      )}
      {subtree === null ? (
        <p className="text-[0.82rem] text-muted-foreground">Reading the journeys under this space…</p>
      ) : (
        subtree.children.map((child) => <SpaceJourneys key={child.ids.join('/')} space={child} depth={1} onTree={onTree} />)
      )}
    </section>
  )
}

/** Whether a space, or one under it, has no journey. */
const withoutJourney = (space: SubtreeView): boolean => space.journey === null || space.children.some(withoutJourney)

/** One space under the open one: its heading, its journey or that it has none, then its children, each the same way. */
function SpaceJourneys({ space, depth, onTree }: { space: SubtreeView; depth: number; onTree: boolean }) {
  const key = space.ids.join('/')
  const id = `space-${key.replace(/\//g, '--')}`
  return (
    <article data-space={key} data-depth={depth} aria-labelledby={id} className="grid gap-1.5" style={{ paddingLeft: `${(depth - 1) * 0.9}rem` }}>
      <h2 id={id} className="flex flex-wrap items-baseline gap-x-2 text-base leading-tight font-semibold tracking-tight">
        <span>{space.journey?.title || space.name}</span>
        <span className="font-mono text-[0.72rem] font-normal text-muted-foreground">{key}</span>
      </h2>
      {space.journey === null ? <p className="text-[0.82rem] text-muted-foreground">{onTree ? 'No journey yet.' : NOT_MOVED_SAID}</p> : <Steps journey={space.journey} />}
      {space.children.map((child) => (
        <SpaceJourneys key={child.ids.join('/')} space={child} depth={depth + 1} onTree={onTree} />
      ))}
    </article>
  )
}

function Steps({ journey }: { journey: JourneyView }) {
  if (journey.plan === 'elsewhere') return <p className="text-[0.82rem] text-muted-foreground">Its steps are kept somewhere this app cannot read; go into its space to see where.</p>
  if (journey.steps.length === 0) return <p className="text-[0.82rem] text-muted-foreground">No steps yet.</p>
  return (
    <ol className="grid gap-1 pl-0">
      {journey.steps.map((step, i) => {
        const part = nameOfPart(journey, step)
        return (
          <li key={`${journey.slug}-${i}`} data-step className="grid grid-cols-[1.6rem_1fr] gap-x-1 text-[0.88rem] leading-6">
            <span className="text-right font-mono text-[0.75rem] text-muted-foreground tabular-nums">{i + 1}.</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {step.title || '(untitled)'}
              {part && part !== step.title ? <span className="text-muted-foreground"> — {part}</span> : null}
              {step.refs.length ? ' ' : null}
              {step.refs.length ? <span className="font-mono text-[0.75rem] text-muted-foreground">{step.refs.join(' ')}</span> : null}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
