import { LIMITS, planAsideSchema, planMarkSchema, type PlanAside, type PlanMark } from 'kehikot-module-protocol'

/**
 * A step's life, as the person lives it: closed with a line and reopened, set aside and resumed, moved
 * out of its epic (to another, or to stand alone) and taken back, a standalone step made an epic, and a
 * step dropped. Pure, and shared by the page and the server (`life.ts` beside `doors.ts` does the
 * writing).
 *
 * ## What is stored, and why it may be
 *
 * Two of these are the person's acts and nothing else, so they are kept on the step the moment they
 * happen, in the protocol's spelling (2.119.0), and published with the plan: `marked { at, says }` — the
 * step is done, in their words ("merged in !81", "not needed after all") — and `aside { at }` — nobody's
 * turn, for now. Neither is a copy of anything: whose turn a step is stays the host's reading
 * (`steps.status`), which takes a mark over everything, a working conversation over set aside, and set
 * aside over blocked. Closing takes set aside off: a closed step is nobody's turn for a better reason.
 *
 * ## A standalone step
 *
 * A step on its own, in no epic yet: a journey of its own holding that one step, marked `alone`. It is
 * made when a step is moved out of its epic to stand alone, and becomes an ordinary epic when the person
 * (or an agent) makes an epic of it.
 *
 * ## What a step was moved from
 *
 * `movedFrom` on a step: the epics and parts it stood in before (newest last, at most `MOVED_FROM_MOST`).
 * Its conversation was started where it stood then and is still there, so that is where it is told.
 */

export type Mark = PlanMark
export type Aside = PlanAside

const objectOf = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null)

/** The person's done mark on a step, or null: a bad one is no mark, as a reader of the plan has it. */
export function markOf(step: unknown): Mark | null {
  const read = planMarkSchema.safeParse(objectOf(step)?.marked)
  return read.success ? read.data : null
}

/** Since when a step is set aside, or null. A closed step is not set aside, whatever the record says. */
export function asideOf(step: unknown): Aside | null {
  if (markOf(step)) return null
  const read = planAsideSchema.safeParse(objectOf(step)?.aside)
  return read.success ? read.data : null
}

/** The most a closing or dropping line may be: the protocol's, for the mark it is kept in. */
export const LINE_MOST = LIMITS.PLAN_MARK_SAYS

/** A line said with a close or a drop, or why it is not one. Empty is no line: `required` says whether one is needed. */
export function lineIn(value: unknown, required: boolean): { ok: true; line: string | undefined } | { ok: false; error: string } {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  if (!text) return required ? { ok: false, error: 'Say why, in a line: what it was done by, or why it is not needed.' } : { ok: true, line: undefined }
  if (text.length > LINE_MOST) return { ok: false, error: `A line is at most ${LINE_MOST} characters, and that one is ${text.length}.` }
  return { ok: true, line: text }
}

/** Where a step stood before it was moved, newest last. */
export interface MovedFrom {
  epic: string
  part?: string
}

export const MOVED_FROM_MOST = 4

/** What a step says it was moved from, read leniently. */
export function movedFromOf(step: unknown): MovedFrom[] {
  const raw = objectOf(step)?.movedFrom
  if (!Array.isArray(raw)) return []
  return raw.flatMap((one) => {
    const had = objectOf(one)
    if (!had || typeof had.epic !== 'string' || !had.epic) return []
    return [{ epic: had.epic, ...(typeof had.part === 'string' && had.part ? { part: had.part } : {}) }]
  }).slice(-MOVED_FROM_MOST)
}

/** Whether a journey is one standalone step. */
export function isAlone(journey: unknown): boolean {
  return objectOf(journey)?.alone === true
}

/**
 * One change a person or an agent made that can be taken back, as the page is handed it: what happened
 * in words, by whom, and whether it is still the person's to see (an agent's change stays until it is
 * taken back or put away; a person's own is seen as it is made).
 */
export interface ChangeView {
  id: string
  /** A move, a made epic, or (1.24.0) what a step's own conversation did to it: a link, an unlink, a note, a tick, a follow-up step; or a journey an agent began. */
  kind: 'moved' | 'epic' | 'step' | 'created' | 'kinds' | 'begun'
  by: 'person' | 'agent'
  at: string
  said: string
  seen: boolean
}

/** Who did it, as the row says it. */
export const BY_SAID: Record<ChangeView['by'], string> = { person: 'You', agent: 'An agent' }

/** What a step reads as on the page beside its title, for a closed or set-aside step; null otherwise. */
export function lifeBadge(step: unknown): { word: string; title: string } | null {
  const mark = markOf(step)
  if (mark) return { word: 'closed', title: mark.says ? `Closed: ${mark.says}` : 'Closed by a person.' }
  if (asideOf(step)) return { word: 'set aside', title: 'Set aside: nobody’s turn, for now. Resume brings it back.' }
  return null
}
