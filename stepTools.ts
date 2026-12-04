import { CALLER_STEP, LIMITS, plainWords, type CallerStep, type RecordEntry, type StepChange } from 'kehikot-module-protocol'
import { callerTools, recordOnStep, resolveCallerStep } from 'kehikot-module-protocol/serve'

import { keepAsk } from './asks.ts'
import { aloneSlug, changeSaid, keepChange, newId, type Change, type StepDid } from './life.ts'
import { ID } from './manifest.ts'
import { NOWHERE, held, journeyIn, journeySchema, planOf, writeJourney, type Held, type Journey, type Step } from './store.ts'
import { changeOutcome, outcomesOf } from './src/doneWhen.ts'
import { lineIn } from './src/life.ts'
import { planStepIds, stepPart } from './src/part.ts'

/**
 * Tools a step's OWN conversation calls about its step (1.25.0, protocol 2.124.0 `caller-step.ts`): link and
 * unlink a ref, leave a note, tick a Done when, make a follow-up step, and say "I'm done". Each takes no `step`
 * and no `epic`: the caller's place token is the whole of the authority, and the host's record of the start
 * names the step (`resolveCallerStep`). A call that names another step is refused in the protocol's words
 * (`CALLER_STEP_SAYS`), and so is a caller that has no step; nothing is done then.
 *
 * - **Listed only to a caller with a step** (`callerTools`): every other caller sees this door as before.
 * - **A change is a row with a Take back.** Each tool that changes the journey keeps the change beside the
 *   moves and made epics (`changes.json`, `life.ts`), where `take_back` and the page's Take back reach it, and
 *   answers `callerStepAnswerSchema` with `takeBack { op: 'take_back:<id>' }`. It adds a `changed` row to the
 *   step's record (`record.add` with the caller's token). A Kehikot that keeps no record yet is said, not failed.
 * - **"I'm done" asks; it closes nothing.** `im_done` keeps an ask (`asks.ts`) the page shows in the person's
 *   Inbox and on the step, with Close (closed with the agent's line) and Not yet.
 *
 * Only a step of this module's own plans: a conversation started for another module's step is told so.
 */

export interface CallerDoor {
  resolve: (query: URLSearchParams, args: Record<string, unknown>) => Promise<CallerStep>
  record: (mine: Mine, entry: RecordEntry) => ReturnType<typeof recordOnStep>
  list: <T extends { acts?: unknown }>(tools: readonly T[], query: URLSearchParams) => Promise<T[]>
}

type Mine = Extract<CallerStep, { ok: true }>

/** How this door asks the host; a test stands another in. */
export const CALLER: CallerDoor = {
  resolve: (query, args) => resolveCallerStep(query, args),
  record: (mine, entry) => recordOnStep(mine, entry, { module: ID }),
  list: (tools, query) => callerTools(tools, query),
}

const MOST_REF = 200
const MOST_NOTE = 200
const MOST_TITLE = 400
const MOST_BRIEF = 20_000

const annotations = (title: string, readOnlyHint = false) => ({ title, readOnlyHint, destructiveHint: false, idempotentHint: false, openWorldHint: false as const })

const STEP_IS_YOURS = 'It acts on the step this conversation was started for; it takes no step or epic.'

export const CALLER_STEP_TOOLS = {
  link_ref: {
    description: `Link an issue, merge request or pull request (\`ref\`, e.g. "!81", "gh#41") to your own step. ${STEP_IS_YOURS} The person can take it back.`,
    schema: { type: 'object', properties: { ref: { type: 'string', maxLength: MOST_REF, description: 'The tracker ref, e.g. "!81" or "gh#41"' } }, required: ['ref'] },
    annotations: annotations('Link a ref to my step'),
  },
  unlink_ref: {
    description: `Take one ref off your own step. ${STEP_IS_YOURS} The person can take it back.`,
    schema: { type: 'object', properties: { ref: { type: 'string', maxLength: MOST_REF, description: 'The ref to take off, as the step lists it' } }, required: ['ref'] },
    annotations: annotations('Unlink a ref from my step'),
  },
  add_note: {
    description: `Leave a note on your own step, in one line, as yours: work with no ticket, a finding, what is left. ${STEP_IS_YOURS} The person can take it back.`,
    schema: { type: 'object', properties: { text: { type: 'string', maxLength: MOST_NOTE, description: 'One line' } }, required: ['text'] },
    annotations: annotations('Note on my step'),
  },
  tick_done_when: {
    description: `Tick one item of your own step's Done when, by its \`id\` (from \`get_journey\`), once it holds. ${STEP_IS_YOURS} The person can take it back.`,
    schema: { type: 'object', properties: { id: { type: 'string', description: 'The Done when item’s id' } }, required: ['id'] },
    annotations: annotations('Tick a Done when of my step'),
  },
  create_step: {
    description:
      `Make a follow-up step: at the end of your own step's epic, or (\`alone: true\`) standing alone, in no epic. \`brief\` says what it is for; \`ref\` links one ref to it. ${STEP_IS_YOURS} ` +
      'The person can take it back while nothing has happened to it. Nothing is started: `start_step` does that.',
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string', maxLength: MOST_TITLE, description: "What becomes true, phrased from the user's side" },
        brief: { type: 'string', maxLength: MOST_BRIEF, description: 'Why it matters and what it is for' },
        ref: { type: 'string', maxLength: MOST_REF, description: 'A ref that delivers it' },
        alone: { type: 'boolean', description: 'true: it stands alone, in no epic' },
      },
      required: ['title'],
    },
    annotations: annotations('Make a follow-up step'),
  },
  im_done: {
    description:
      `Say your own step is done, in one line (\`line\`: what it was done by). It closes nothing: the person is asked in their Inbox, with Close and Not yet; Close closes it with your line, ` +
      `and you are told what they chose. ${STEP_IS_YOURS}`,
    schema: { type: 'object', properties: { line: { type: 'string', maxLength: LIMITS.PLAN_MARK_SAYS, description: 'One line: what it was done by' } }, required: ['line'] },
    annotations: annotations('I’m done with my step'),
  },
} as const

export type CallerToolName = keyof typeof CALLER_STEP_TOOLS
export const CALLER_TOOL_NAMES = Object.keys(CALLER_STEP_TOOLS) as CallerToolName[]

/** The tools as `tools/list` gives them, each marked `acts: 'caller-step'`. */
export const callerToolList = () =>
  CALLER_TOOL_NAMES.map((name) => ({ name, description: CALLER_STEP_TOOLS[name].description, inputSchema: CALLER_STEP_TOOLS[name].schema, annotations: CALLER_STEP_TOOLS[name].annotations, acts: CALLER_STEP }))

/** The caller-step tools this caller is listed: all of them for a conversation started for a step, none otherwise. */
export function listedFor(query: URLSearchParams): Promise<ReturnType<typeof callerToolList>> {
  return CALLER.list(callerToolList(), query)
}

export const isCallerTool = (name: string): name is CallerToolName => Object.hasOwn(CALLER_STEP_TOOLS, name)

/** What a call is answered with: its words, whether nothing was done, and the structured answer. */
export interface CallerAnswer {
  content: { type: 'text'; text: string }[]
  isError?: true
  structuredContent?: { step: Mine['step']; change?: StepChange; row: string | null }
}

const refused = (text: string): CallerAnswer => ({ content: [{ type: 'text', text }], isError: true })

/** One line of text, as a tool takes it; null when there is none. */
function oneLine(value: unknown, most: number): { ok: true; text: string } | { ok: false; why: string } {
  const text = typeof value === 'string' ? plainWords(value).replace(/\s+/g, ' ').trim() : ''
  if (!text) return { ok: false, why: 'it is empty' }
  if (text.length > most) return { ok: false, why: `it is ${text.length} characters, and the most is ${most}` }
  return { ok: true, text }
}

const clipped = (text: string): string => (text.length > LIMITS.RECORD_TEXT ? `${text.slice(0, LIMITS.RECORD_TEXT - 1)}…` : text)

interface Found {
  store: Held
  journey: Journey
  at: number
  step: Step
}

/** The caller's step in this project's journeys, or why it cannot be acted on. */
function found(mine: Mine): Found | { why: string } {
  const where = `${mine.step.id} in ${mine.step.epic}`
  if (mine.step.module !== ID) return { why: `This tool acts on a step of Journeys, and this conversation was started for a step another module keeps (${where}). Nothing was done.` }
  const store = held(mine.project)
  if (store.nowhere) return { why: `${NOWHERE} Nothing was done.` }
  if (store.trouble) return { why: `${store.trouble} Nothing was done.` }
  const journey = journeyIn(store, mine.step.epic)
  if (!journey) return { why: `Your step (${where}) is in no journey here any more. Nothing was done.` }
  if (planOf(journey).kind === 'elsewhere') return { why: `${mine.step.epic} keeps its steps somewhere this app cannot read, so nothing was done.` }
  const at = planStepIds(journey.steps).indexOf(mine.step.id)
  if (at < 0) return { why: `Your step (${where}) is no longer in ${mine.step.epic}: it was moved or dropped. Nothing was done.` }
  return { store, journey, at, step: journey.steps[at]! }
}

/** The row added to the step's record, and what to say when it was not. */
async function recorded(mine: Mine, entry: RecordEntry): Promise<{ row: string | null; said: string }> {
  const asked = await CALLER.record(mine, entry).catch((error: unknown) => ({ ok: false as const, why: error instanceof Error ? error.message : String(error) }))
  if (asked.ok && asked.data.outcome === 'added' && asked.data.id) return { row: asked.data.id, said: '' }
  if (!asked.ok && ('declined' in asked && asked.declined === 'host-too-old')) {
    return { row: null, said: ' This Kehikot keeps no record of a step yet, so it is not on the step’s record: update Kehikot for that.' }
  }
  const why = asked.ok ? asked.data.why : asked.why
  return { row: null, said: ` It is not on the step’s record: ${why || 'Kehikot did not add it, and did not say why.'}` }
}

/** A change kept, recorded and answered. */
async function answered(mine: Mine, change: Change, said: string): Promise<CallerAnswer> {
  const kept = keepChange(mine.project, change)
  const stepChange: StepChange = {
    id: change.id,
    module: ID,
    what: clipped(changeSaid(change).replace(/^An agent /, '').replace(/^./, (first) => first.toUpperCase())),
    at: change.at,
    by: { module: ID, ...(mine.conversation ? { session: mine.conversation } : {}) },
    ...(kept.unkept ? {} : { takeBack: { op: `take_back:${change.id}` } }),
  }
  const row = await recorded(mine, { kind: 'changed', text: stepChange.what, ...(stepChange.takeBack ? { takeBack: stepChange.takeBack } : {}), ...(mine.conversation ? { session: mine.conversation } : {}) })
  const back = kept.unkept ? kept.unkept : ` The person can take it back (change ${change.id}).`
  return { content: [{ type: 'text', text: `${said}${back}${row.said}` }], structuredContent: { step: mine.step, change: stepChange, row: row.row } }
}

/** Nothing changed, said in words, with the step. */
const unchanged = (mine: Mine, text: string): CallerAnswer => ({ content: [{ type: 'text', text }], structuredContent: { step: mine.step, row: null } })

const didOf = (mine: Mine, at: Found, did: StepDid, value: string, label?: string): Change => ({
  id: newId(),
  at: new Date().toISOString(),
  by: 'agent',
  kind: 'step',
  did,
  title: at.step.title,
  slug: at.journey.slug,
  step: mine.step.id,
  value,
  ...(label ? { label } : {}),
})

/** Write the step back changed; the written journey's step, or why not. */
function rewrite(project: string, at: Found, next: Step): { ok: true; unpublished: string } | { ok: false; why: string } {
  const written = writeJourney(project, { ...at.journey, steps: at.journey.steps.map((one, i) => (i === at.at ? next : one)) })
  if (!written.ok) return { ok: false, why: `${written.error} Nothing was changed.` }
  return { ok: true, unpublished: written.unpublished ? ` ${written.unpublished}` : '' }
}

/** One call of a caller-step tool, answered. Never throws. */
export async function callCallerTool(name: CallerToolName, query: URLSearchParams, args: Record<string, unknown>): Promise<CallerAnswer> {
  try {
    const mine = await CALLER.resolve(query, args)
    if (!mine.ok) return refused(mine.why)
    const at = found(mine)
    if ('why' in at) return refused(at.why)
    return await work(name, mine, at, args)
  } catch (error) {
    return refused(`That could not be done: ${error instanceof Error ? error.message : String(error)}. Nothing was changed.`)
  }
}

async function work(name: CallerToolName, mine: Mine, at: Found, args: Record<string, unknown>): Promise<CallerAnswer> {
  const project = mine.project
  const title = `“${at.step.title}”`
  switch (name) {
    case 'link_ref': {
      const ref = oneLine(args.ref, MOST_REF)
      if (!ref.ok || /\s/.test(ref.text)) return refused(`That is not a ref (${ref.ok ? 'it has a space in it' : ref.why}): pass one, e.g. "!81" or "gh#41". Nothing was linked.`)
      if (at.step.refs.includes(ref.text)) return unchanged(mine, `${ref.text} is linked to ${title} already. Nothing was changed.`)
      const out = rewrite(project, at, { ...at.step, refs: [...at.step.refs, ref.text] })
      if (!out.ok) return refused(out.why)
      return answered(mine, didOf(mine, at, 'linked', ref.text), `Linked ${ref.text} to ${title}.${out.unpublished}`)
    }
    case 'unlink_ref': {
      const ref = oneLine(args.ref, MOST_REF)
      if (!ref.ok || !at.step.refs.includes(ref.text)) {
        return refused(`${ref.ok ? ref.text : 'That'} is not linked to ${title}${at.step.refs.length ? `; it links ${at.step.refs.join(', ')}` : ', which links nothing'}. Nothing was changed.`)
      }
      const out = rewrite(project, at, { ...at.step, refs: at.step.refs.filter((one) => one !== ref.text) })
      if (!out.ok) return refused(out.why)
      return answered(mine, didOf(mine, at, 'unlinked', ref.text), `Took ${ref.text} off ${title}.${out.unpublished}`)
    }
    case 'add_note': {
      const note = oneLine(args.text, MOST_NOTE)
      if (!note.ok) return refused(`A note is one line of at most ${MOST_NOTE} characters, and ${note.why}. Nothing was noted.`)
      const out = rewrite(project, at, { ...at.step, notes: [...at.step.notes, note.text] })
      if (!out.ok) return refused(out.why)
      return answered(mine, didOf(mine, at, 'noted', note.text), `Noted on ${title}: ${note.text}${out.unpublished}`)
    }
    case 'tick_done_when': {
      const id = typeof args.id === 'string' ? args.id.trim() : ''
      const outcomes = outcomesOf(at.step)
      const outcome = outcomes.find((one) => one.id === id)
      if (!outcome) {
        return refused(`${id ? `"${id.slice(0, 60)}" is not` : 'Name'} an item of ${title}'s Done when${outcomes.length ? `: its items are ${outcomes.map((one) => `${one.id} (“${one.text}”)`).join(', ')}` : ', which has none'}. Nothing was ticked.`)
      }
      if (outcome.done) return unchanged(mine, `“${outcome.text}” is ticked already. Nothing was changed.`)
      const ticked = changeOutcome(at.step, { tick: id, done: true })
      if (!ticked.ok) return refused(`${ticked.error} Nothing was ticked.`)
      const out = rewrite(project, at, ticked.step)
      if (!out.ok) return refused(out.why)
      return answered(mine, didOf(mine, at, 'ticked', id, outcome.text), `Ticked “${outcome.text}” on ${title}.${out.unpublished}`)
    }
    case 'create_step':
      return created(mine, at, args)
    case 'im_done': {
      const line = lineIn(args.line, true)
      if (!line.ok) return refused(`${line.error} Nothing was asked.`)
      const why = keepAsk(project, {
        id: newId(),
        at: new Date().toISOString(),
        slug: at.journey.slug,
        step: mine.step.id,
        ...(stepPart(at.step) ? { part: stepPart(at.step)! } : {}),
        title: at.step.title,
        line: line.line!,
      })
      if (why) return refused(`The person could not be asked: ${why} Nothing was asked.`)
      const row = await recorded(mine, { kind: 'did', text: clipped(`Said it is done: ${line.line}`), ...(mine.conversation ? { session: mine.conversation } : {}) })
      return {
        content: [{ type: 'text', text: `Asked the person to close ${title} with your line. They see it in their Inbox, with Close and Not yet; you are told what they choose. Do not ask again.${row.said}` }],
        structuredContent: { step: mine.step, row: row.row },
      }
    }
  }
}

async function created(mine: Mine, at: Found, args: Record<string, unknown>): Promise<CallerAnswer> {
  const project = mine.project
  const title = oneLine(args.title, MOST_TITLE)
  if (!title.ok) return refused(`A step's title is one line of at most ${MOST_TITLE} characters, and ${title.why}. Nothing was made.`)
  const brief = typeof args.brief === 'string' ? args.brief.trim() : ''
  if (brief.length > MOST_BRIEF) return refused(`A brief is at most ${MOST_BRIEF} characters, and that one is ${brief.length}. Nothing was made.`)
  let refs: string[] = []
  if (args.ref !== undefined && args.ref !== '') {
    const ref = oneLine(args.ref, MOST_REF)
    if (!ref.ok || /\s/.test(ref.text)) return refused('`ref` is not a ref: pass one, e.g. "!81", or leave it out. Nothing was made.')
    refs = [ref.text]
  }
  const step = { title: title.text, body: brief, refs, notes: [] } as Step
  const alone = args.alone === true
  let written: ReturnType<typeof writeJourney>
  if (alone) {
    const made = journeySchema.safeParse({ slug: aloneSlug(project, at.store, title.text), title: title.text, alone: true, steps: [step] })
    if (!made.success) return refused('A journey of its own could not be made for that step. Nothing was made.')
    written = writeJourney(project, made.data)
  } else {
    written = writeJourney(project, { ...at.journey, steps: [...at.journey.steps, step] })
  }
  if (!written.ok) return refused(`${written.error} Nothing was made.`)
  const landed = written.journey.steps[written.journey.steps.length - 1]
  const change: Change = { id: newId(), at: new Date().toISOString(), by: 'agent', kind: 'created', title: title.text, slug: written.journey.slug, alone, landed }
  const where = alone ? `standing alone, as ${written.journey.slug}` : `at the end of ${written.journey.slug}`
  const noPart = !alone && written.keeper.by === 'host' ? ' It is in no part: the host keeps that list; a part is added there, then given to the step.' : ''
  return answered(mine, change, `Made the step “${title.text}”, ${where}.${noPart}${written.unpublished ? ` ${written.unpublished}` : ''} Nothing is started: start_step does that.`)
}

