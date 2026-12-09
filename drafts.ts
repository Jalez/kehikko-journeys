import { randomBytes } from 'node:crypto'

import { CALLER_DRAFT, DRAFT_ID, LIMITS, callerDraftOf, plainWords, type CallerDraft, type DoorPlace, type StepChange } from 'kehikot-module-protocol'
import { attach, hostPlace, placeTokenOf, publish } from 'kehikot-module-protocol/serve'

import { ID } from './manifest.ts'
import { DRAFT_EVENT } from './wire/draft.ts'

/**
 * Preparing a step or an epic with an agent (protocol 2.126.0, Jalez/kehikko-journeys#74).
 *
 * A DRAFT is what the person is writing before anything exists: a new step, or an existing epic's next steps. The page
 * holds what the person typed; this server holds what the agent proposed, by the draft's id, in memory and nowhere else:
 * nothing is written to the project until the person presses Start, which saves the step as written through the page's
 * ordinary save. A draft that is closed is thrown away here too (`discard`), and one nobody has touched for a day goes.
 *
 * The agent fills fields through ONE door tool, `propose_fields`, marked `acts: 'caller-draft'`: it acts on the draft the
 * calling conversation was started for, as the HOST's record of that start says (`DoorPlace.draft`, `callerDraftOf`), and
 * never on one a call names. It says `readOnlyHint: true` — writing into a draft the person has not made is nothing they
 * would have to undo — so a conversation that only reads may call it. Each field it writes is one change with a Take back
 * (the shape of Jalez/kehikko-protocol#181), which the page shows beside the field.
 */

/** What a draft has, as the agent may propose it. Every field is optional; what is not proposed is left as the person has it. */
export interface DraftFields {
  title?: string
  body?: string
  /** The kind of work, in words (development, review, investigation…). */
  kind?: string
  /** The outcomes that say it is done, one line each. */
  doneWhen?: string[]
  /** What it needs first, one line each. */
  needs?: string[]
  /** Issues, changes and links it is about. */
  refs?: string[]
  /** For an existing epic's next steps: each step's title and what it is. */
  steps?: { title: string; body: string }[]
  /** For an epic: what its manager (the person, or the agent that runs it) should be told, in words. */
  words?: string
}
export type DraftField = keyof DraftFields
export const DRAFT_FIELDS = ['title', 'body', 'kind', 'doneWhen', 'needs', 'refs', 'steps', 'words'] as const satisfies readonly DraftField[]

/** One field the agent wrote: what it was before, what it is now, and the change's id for the Take back. */
export interface DraftChange {
  id: string
  field: DraftField
  before: DraftFields[DraftField] | null
  after: DraftFields[DraftField]
  at: string
}

export interface Draft {
  id: string
  epic: string | null
  /** What the agent has proposed, field by field, as it stands after every change not taken back. */
  fields: DraftFields
  /** Every change, oldest first; a taken-back one is gone from here. */
  changes: DraftChange[]
  touched: number
}

const KEPT_MS = 24 * 60 * 60_000
const MOST_DRAFTS = 64
const MOST_CHANGES = 200
const MOST = { title: 200, body: 20_000, kind: 80, line: 400, list: 30, steps: 20 } as const

const drafts = new Map<string, Draft>()
const keyOf = (project: string, id: string) => `${project}\n${id}`

/**
 * The page hears that a draft changed instead of asking every two seconds (#548): one server-sent-event stream per open
 * draft (`GET /api/draft/events`, the protocol's `attach`/`publish`, 2.32.0), told `draft` on each write here — a
 * proposal, a Take back, a discard — and once as it connects, so a page reads what the agent proposed then and only then.
 */
const topicOf = (project: string, id: string) => `draft:${keyOf(project, id)}`
const told = (project: string, id: string): void => void publish(topicOf(project, id), { changed: true }, DRAFT_EVENT)

/** A page following one draft: told `draft` at once and on each change. Returns what to call when the stream closes. */
export function listenDraft(project: string, id: string, emit: (event: unknown, name?: string) => void): () => void {
  emit({ changed: true }, DRAFT_EVENT)
  const on = attach(topicOf(project, id), emit)
  return () => on?.close()
}

/** A draft as the page reads it; null for one this server holds nothing of (the agent has proposed nothing yet). */
export function draftOf(project: string, id: string, now = Date.now()): Draft | null {
  sweep(now)
  return drafts.get(keyOf(project, id)) ?? null
}

/** The person closed the draft: everything the agent proposed for it is gone. True when there was something. */
export function discard(project: string, id: string): boolean {
  const had = drafts.delete(keyOf(project, id))
  if (had) told(project, id)
  return had
}

/** Take back one change the agent made: its field goes back to what it was before, and the change is gone. */
export function takeBackDraft(project: string, id: string, change: string): { ok: true; draft: Draft } | { ok: false; why: string } {
  const draft = drafts.get(keyOf(project, id))
  const at = draft ? draft.changes.findIndex((one) => one.id === change) : -1
  if (!draft || at < 0) return { ok: false, why: 'That change is not in this draft any more, so nothing was taken back.' }
  const one = draft.changes[at]!
  draft.changes.splice(at, 1)
  const later = draft.changes.findLast((other) => other.field === one.field)
  if (later) (draft.fields as Record<string, unknown>)[one.field] = later.after
  else if (one.before === null) delete draft.fields[one.field]
  else (draft.fields as Record<string, unknown>)[one.field] = one.before
  draft.touched = Date.now()
  told(project, id)
  return { ok: true, draft }
}

function sweep(now: number): void {
  for (const [key, one] of drafts) if (now - one.touched > KEPT_MS) drafts.delete(key)
  while (drafts.size > MOST_DRAFTS) drafts.delete(drafts.keys().next().value!)
}

/* ------------------------------------------------------------------------ the tool */

const line = (value: unknown, most: number): string | null => {
  if (typeof value !== 'string') return null
  const text = plainWords(value).replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, most) : null
}
const text = (value: unknown, most: number): string | null => {
  if (typeof value !== 'string') return null
  const said = plainWords(value).trim()
  return said ? said.slice(0, most) : null
}
const lines = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) return null
  return value.map((one) => line(one, MOST.line)).filter((one): one is string => one !== null).slice(0, MOST.list)
}

/** What a call proposes, read field by field; what does not fit is left out and said. */
export function proposed(args: Record<string, unknown>): { fields: DraftFields; skipped: string[] } {
  const fields: DraftFields = {}
  const skipped: string[] = []
  const take = <K extends DraftField>(key: K, value: DraftFields[K] | null) => {
    if (!Object.hasOwn(args, key)) return
    if (value === null || (Array.isArray(value) && value.length === 0 && (args[key] as unknown[] | undefined)?.length)) skipped.push(key)
    else fields[key] = value
  }
  take('title', line(args.title, MOST.title))
  take('body', text(args.body, MOST.body))
  take('kind', line(args.kind, MOST.kind))
  take('doneWhen', lines(args.doneWhen))
  take('needs', lines(args.needs))
  take('refs', lines(args.refs))
  take('words', text(args.words, MOST.body))
  if (Object.hasOwn(args, 'steps')) {
    const steps = Array.isArray(args.steps)
      ? args.steps
          .map((one) => (one && typeof one === 'object' ? { title: line((one as { title?: unknown }).title, MOST.title), body: text((one as { body?: unknown }).body, MOST.body) ?? '' } : null))
          .filter((one): one is { title: string; body: string } => !!one && one.title !== null)
          .slice(0, MOST.steps)
      : null
    if (steps && steps.length) fields.steps = steps
    else skipped.push('steps')
  }
  return { fields, skipped }
}

export const PROPOSE_FIELDS = 'propose_fields'

const words = { type: 'string' } as const
const list = { type: 'array', items: { type: 'string' } } as const

/** The tool as `tools/list` lists it. */
export const proposeFieldsTool = () => ({
  name: PROPOSE_FIELDS,
  description:
    'Fill the fields of the draft this conversation was started to prepare (a new step, or an existing epic’s next steps): pass only the fields you have something for. Each one you pass replaces what you proposed for it before; the person sees it beside the field, edits it freely, and can take it back. Nothing exists until the person presses Start. It acts on this conversation’s own draft and takes no draft id.',
  inputSchema: {
    type: 'object',
    properties: {
      title: { ...words, description: 'The step’s title: one line.' },
      body: { ...words, description: 'What the step is, for the person who does it.' },
      kind: { ...words, description: 'The kind of work, in words: development, review, investigation, CI fix…' },
      doneWhen: { ...list, description: 'The outcomes that say it is done, one line each.' },
      needs: { ...list, description: 'What it needs first, one line each.' },
      refs: { ...list, description: 'Issues, merge or pull requests and links it is about.' },
      steps: { type: 'array', items: { type: 'object', properties: { title: words, body: words }, required: ['title'] }, description: 'For an epic’s next steps: each step’s title and what it is.' },
      words: { ...words, description: 'For an epic: what its manager should be told.' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Propose a draft’s fields', readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  acts: CALLER_DRAFT,
})

/** How this door learns the caller's place; a test stands another in. */
export const DRAFT_HOST = {
  place: async (query: URLSearchParams): Promise<DoorPlace | null> => {
    const token = placeTokenOf(query)
    return token ? hostPlace(token).catch(() => null) : null
  },
}

export interface DraftAnswer {
  content: { type: 'text'; text: string }[]
  isError?: true
  structuredContent?: { draft: string; changes: StepChange[] }
}

/** A call of `propose_fields`, answered: the caller's own draft filled, or why nothing was done. */
export async function proposeFields(query: URLSearchParams, args: Record<string, unknown>, now = new Date()): Promise<DraftAnswer> {
  const mine: CallerDraft = callerDraftOf(await DRAFT_HOST.place(query), ID, args)
  if (!mine.ok) return { content: [{ type: 'text', text: mine.why }], isError: true }
  if (!DRAFT_ID.test(mine.draft.id)) return { content: [{ type: 'text', text: 'That draft cannot be read. Nothing was done.' }], isError: true }
  const { draft: _named, ...rest } = args
  const { fields, skipped } = proposed(rest)
  const given = Object.keys(fields) as DraftField[]
  if (!given.length) return { content: [{ type: 'text', text: `Nothing was proposed: pass at least one of ${DRAFT_FIELDS.join(', ')}.${skipped.length ? ` These could not be read: ${skipped.join(', ')}.` : ''}` }], isError: true }
  sweep(now.getTime())
  const key = keyOf(mine.project, mine.draft.id)
  const draft = drafts.get(key) ?? { id: mine.draft.id, epic: mine.draft.epic, fields: {}, changes: [], touched: now.getTime() }
  const changes: StepChange[] = []
  for (const field of given) {
    const change: DraftChange = { id: randomBytes(6).toString('hex'), field, before: (draft.fields[field] as DraftFields[DraftField] | undefined) ?? null, after: fields[field], at: now.toISOString() }
    ;(draft.fields as Record<string, unknown>)[field] = fields[field]
    draft.changes.push(change)
    changes.push({ id: change.id, module: ID, what: `Proposed the draft’s ${field}`, at: change.at, by: { module: ID, ...(mine.conversation ? { session: mine.conversation.slice(0, LIMITS.TITLE) } : {}) }, takeBack: { op: `take_back_draft:${change.id}` } })
  }
  while (draft.changes.length > MOST_CHANGES) draft.changes.shift()
  draft.touched = now.getTime()
  drafts.set(key, draft)
  told(mine.project, mine.draft.id)
  const said = `Proposed ${given.join(', ')} for the draft. The person sees each beside its field, edits it freely and can take it back; nothing exists until they press Start.${skipped.length ? ` These could not be read and were left out: ${skipped.join(', ')}.` : ''}`
  return { content: [{ type: 'text', text: said }], structuredContent: { draft: mine.draft.id, changes } }
}

/** For a test: forget every draft. */
export function forgetDrafts(): void {
  drafts.clear()
}
