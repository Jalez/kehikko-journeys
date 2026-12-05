import { PLAN_ID, SECTION_EPIC, SECTION_STEP, type StepSection, type StepStatus } from 'kehikot-module-protocol'

/**
 * The sections this module contributes beside a step's record (protocol 2.124.0, `sections` in the manifest), and
 * the page's view mode that draws one of them for one step.
 *
 * A host draws a step's own page: the record down the middle, and beside it every module's contributed sections,
 * laid out by `order`. Each section is this module's own page, framed on this module's origin, at its `view` with
 * the step filled in: `/app?section=<id>&epic=<epic>&step=<step>`. The page reads that address once, at load
 * (`sectionOf`), and then draws that one section for that one step, compact, and nothing else of itself: no
 * header, no footer, no filter, no Inbox items, nothing that moves the host's view. The theme is the host's, from
 * its greeting, as for the page.
 *
 * The step is named by the address and not by the canvas: a step's page may be open for a step of another space
 * than the one the canvas stands on, so the epic in the address is the one read.
 *
 * Pure: the page and the manifest both read this file.
 */

/** The address a section's view is drawn at; `{epic}` and `{step}` are filled by the host. */
const viewOf = (id: string): string => `/app?section=${id}&epic=${SECTION_EPIC}&step=${SECTION_STEP}`

/**
 * What this module contributes, in the order of the protocol's example: every action at the top (0), whose turn
 * (10), Done when (15), links (30). Titles are words a person reads, one line each.
 */
export const SECTIONS = [
  { id: 'actions', for: 'step', order: 0, title: 'Actions', view: viewOf('actions') },
  { id: 'whose-turn', for: 'step', order: 10, title: 'Whose turn', view: viewOf('whose-turn') },
  { id: 'done-when', for: 'step', order: 15, title: 'Done when', view: viewOf('done-when') },
  { id: 'links', for: 'step', order: 30, title: 'Links', view: viewOf('links') },
] as const satisfies readonly StepSection[]

export type SectionId = (typeof SECTIONS)[number]['id']

/** One section for one step: what the page draws in section mode. */
export interface Shown {
  id: SectionId
  epic: string
  step: string
}

const EPIC = /^[a-z0-9-]{1,80}$/

/** The section an address asks for, or null: the page as it always was. One that does not read is null too. */
export function sectionOf(search: string): Shown | null {
  let query: URLSearchParams
  try {
    query = new URLSearchParams(search)
  } catch {
    return null
  }
  const id = query.get('section')
  const epic = query.get('epic') ?? ''
  const step = query.get('step') ?? ''
  const known = SECTIONS.find((one) => one.id === id)
  if (!known || !EPIC.test(epic) || !PLAN_ID.test(step)) return null
  return { id: known.id, epic, step }
}

/**
 * Whether "Whose turn" has more to say than the host's pill does, and what. The pill says whose turn; this says
 * why, and only while it is the person's: a conversation waits for them, failed to start, or finished its turn.
 * Null otherwise: the section stays quiet rather than repeat the pill.
 */
export function turnSaid(status: Pick<StepStatus, 'turn' | 'why' | 'runs'> | null): { why: string; run: string | null } | null {
  if (!status || status.turn !== 'you') return null
  const newest = status.runs[0]
  const run = newest ? `${newest.agent.name || 'Its agent'}: ${RUN_SAID[newest.state] ?? RUN_SAID.unknown}` : null
  const why = status.why.trim()
  if (!why && !run) return null
  return { why, run }
}

/** A run's state in words, for the line under "Whose turn". */
const RUN_SAID: Record<string, string> = {
  starting: 'starting',
  working: 'working',
  waits: 'waiting for you',
  finished: 'its turn ended',
  asleep: 'not running now',
  failed: 'it failed to start',
  unknown: 'did not say',
}

/** The conversation a step's newest run is, when there is one to open: its agent module keeps it by this id. */
export function conversationOf(status: Pick<StepStatus, 'runs'> | null): string | null {
  for (const run of status?.runs ?? []) if (run.session) return run.session
  return null
}
