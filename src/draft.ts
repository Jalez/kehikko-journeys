import { AGENT_TASKS, serviceCalled } from 'kehikot-module-protocol'

import { subscribe } from 'kehikot-module-protocol/client'

import { DRAFT_EVENT, DRAFT_EVENTS_PATH } from '../wire/draft.ts'
import { get, post, standingIn } from './store/api.ts'

/**
 * A draft on the page (protocol 2.126.0, Jalez/kehikko-journeys#74): a new step, or an existing epic's next steps, that
 * does not exist until the person presses Start. Its fields are the person's to type; an agent asked to prepare it (a
 * conversation that only reads, started through the host) proposes fields through Journeys' door (`propose_fields`,
 * `drafts.ts` on the server), and each field shows what the agent wrote beside what the person has.
 *
 * Pure rules (`shown`, `startFields`, `briefFor`) beside one small store: the page's other state does not move for a draft.
 * Closing throws it away — here, on the server, and the conversation that was preparing it (`stop { forDraft }`) — and says
 * so in one line that goes with the next thing the person does.
 */

export interface Fields {
  title: string
  body: string
  kind: string
  doneWhen: string[]
  needs: string[]
  refs: string[]
  steps: { title: string; body: string }[]
  words: string
}
export type Field = keyof Fields
export const FIELDS: readonly Field[] = ['title', 'body', 'kind', 'doneWhen', 'needs', 'refs', 'steps', 'words']
/** The fields a new step has; an epic's next steps have their steps and the manager's words. */
export const STEP_FIELDS: readonly Field[] = ['title', 'body', 'kind', 'doneWhen', 'needs', 'refs']
export const EPIC_FIELDS: readonly Field[] = ['steps', 'words']

export interface AgentChange {
  id: string
  field: Field
  at: string
}
/** What the server holds of the agent's proposals (`drafts.ts`' `Draft`), as far as the page reads it. */
export interface Proposed {
  fields: Partial<Fields>
  changes: (AgentChange & { before: unknown; after: unknown })[]
}

export interface Open {
  id: string
  kind: 'step' | 'epic'
  /** The epic whose next steps these are (`kind: 'epic'`), or the journey a new step goes into. */
  epic: string
  /** Where a new step goes (one past the end appends), and the part it is for. */
  position: number
  forPart: string | null
  /** What the person typed, field by field: it wins over the agent's for that field. */
  typed: Partial<Fields>
  agent: Proposed | null
  preparing: 'no' | 'asking' | 'on'
  said: string
}

export interface DraftState {
  open: Open | null
  /** One line after a draft was closed or started, until the next draft. */
  closed: string
}

let state: DraftState = { open: null, closed: '' }
const listeners = new Set<() => void>()
const set = (patch: Partial<DraftState>) => {
  state = { ...state, ...patch }
  for (const one of listeners) one()
}
export const draftSnapshot = (): DraftState => state
export function subscribeDraft(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const empty = (field: Field): Fields[Field] => (field === 'doneWhen' || field === 'needs' || field === 'refs' || field === 'steps' ? [] : '')

/** A field as the page shows it: what the person typed, else what the agent proposed, else empty; and whose it is. */
export function shown<F extends Field>(draft: Pick<Open, 'typed' | 'agent'>, field: F): { value: Fields[F]; by: 'person' | 'agent' | 'none'; agent: Fields[F] | null } {
  const agent = (draft.agent?.fields[field] as Fields[F] | undefined) ?? null
  if (Object.hasOwn(draft.typed, field)) return { value: draft.typed[field] as Fields[F], by: 'person', agent }
  if (agent !== null) return { value: agent, by: 'agent', agent }
  return { value: empty(field) as Fields[F], by: 'none', agent: null }
}

/** The newest change the agent made to a field, for its Take back; null for none. */
export const lastChange = (draft: Pick<Open, 'agent'>, field: Field): AgentChange | null => draft.agent?.changes.findLast((one) => one.field === field) ?? null

/** A project's kind of work, as far as a draft reads it (`workKinds.ts`). */
export interface KindOf {
  id: string
  name: string
}

/** The kind a draft names, by its id or its name (any case), among the project's kinds; null for none or one that is not there. */
export function kindIn(said: string, kinds: readonly KindOf[]): string | null {
  const word = said.trim().toLowerCase()
  if (!word) return null
  return kinds.find((one) => one.id === word || one.name.trim().toLowerCase() === word)?.id ?? null
}

/** What Start saves for a new step: the step's four fields, its outcomes, its kind (one of the project's, by id), and what it needs said as notes (a step has no field for that). */
export function startFields(draft: Pick<Open, 'typed' | 'agent'>, kinds: readonly KindOf[] = []): { title: string; body: string; refs: string[]; notes: string[]; doneWhen: { text: string }[]; kind?: string } {
  const kind = kindIn(shown(draft, 'kind').value, kinds)
  const needs = shown(draft, 'needs').value
  return {
    title: shown(draft, 'title').value.trim(),
    body: shown(draft, 'body').value,
    refs: shown(draft, 'refs').value,
    notes: needs.map((one) => `Needs: ${one}`),
    doneWhen: shown(draft, 'doneWhen').value.map((text) => ({ text })),
    ...(kind ? { kind } : {}),
  }
}

/** What Start saves for an epic's next steps: each step, the manager's words a note on the first. */
export function startSteps(draft: Pick<Open, 'typed' | 'agent'>): { title: string; body: string; refs: string[]; notes: string[] }[] {
  const words = shown(draft, 'words').value.trim()
  return shown(draft, 'steps')
    .value.filter((one) => one.title.trim())
    .map((one, i) => ({ title: one.title.trim(), body: one.body, refs: [], notes: i === 0 && words ? [`For the epic’s manager: ${words}`] : [] }))
}

/** What the agent is told: what this draft is, that it only reads, and the one tool it fills the draft with. */
export function briefFor(draft: Pick<Open, 'kind' | 'epic' | 'typed' | 'agent'>, journeyTitle: string, kinds: readonly KindOf[] = []): { title: string; brief: string } {
  const what = draft.kind === 'step' ? `a new step of the journey “${journeyTitle}” (${draft.epic})` : `the next steps of the epic “${journeyTitle}” (${draft.epic})`
  const fields = draft.kind === 'step' ? 'title, body, kind, doneWhen, needs and refs' : 'steps (each with a title and a body) and words (what the epic’s manager should be told)'
  const typed = (draft.kind === 'step' ? STEP_FIELDS : EPIC_FIELDS)
    .map((field) => [field, shown(draft, field).value] as const)
    .filter(([, value]) => (Array.isArray(value) ? value.length > 0 : String(value).trim() !== ''))
    .map(([field, value]) => `- ${field}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
  return {
    title: draft.kind === 'step' ? `Prepare a step: ${shown(draft, 'title').value.trim() || journeyTitle}`.slice(0, 200) : `Prepare the next steps of ${journeyTitle}`.slice(0, 200),
    brief: [
      `Help the person prepare ${what}. Read the project as much as you need: its code, its journeys, its issues.`,
      `Fill the draft with the Journeys tool \`propose_fields\` (${fields}); pass only what you have, and call it again as you learn more. The person sees each field you write, edits it freely, and makes it with Start. Nothing exists until then.`,
      ...(draft.kind === 'step' && kinds.length ? [`For kind, give one of this project's kinds of work by its id: ${kinds.map((one) => `${one.id} (${one.name})`).join(', ')}.`] : []),
      ...(typed.length ? ['What the person has written so far:', ...typed] : []),
    ].join('\n'),
  }
}

/* ------------------------------------------------------------------------ the store */

const newId = (): string => `d-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`.slice(0, 40)

/** Open a draft: a new step (at `position`, for a part with none or a part of its own), or an epic's next steps. The line of a closed one goes. */
export function openDraft(kind: 'step' | 'epic', epic: string, position: number, forPart: string | null = null): void {
  set({ open: { id: newId(), kind, epic, position, forPart, typed: {}, agent: null, preparing: 'no', said: '' }, closed: '' })
}

/** The person typed into a field: theirs from now on, whatever the agent proposes. */
export function typeField<F extends Field>(field: F, value: Fields[F]): void {
  if (!state.open) return
  set({ open: { ...state.open, typed: { ...state.open.typed, [field]: value } } })
}

/** Use what the agent wrote for a field instead of what the person typed there. */
export function useAgent(field: Field): void {
  if (!state.open) return
  const { [field]: _gone, ...typed } = state.open.typed
  set({ open: { ...state.open, typed } })
}

/** Read what the agent proposed, again. Kept only while the same draft is open. */
export async function readProposed(): Promise<void> {
  const open = state.open
  if (!open || open.preparing === 'no') return
  const got = await get<{ ok: boolean; draft: Proposed | null }>('/api/draft', { id: open.id }).catch(() => null)
  if (!got?.ok || state.open?.id !== open.id) return
  set({ open: { ...state.open, agent: got.draft } })
}

/**
 * While an agent prepares the open draft, read what it proposed when the server says the draft changed (`draft` on
 * `GET /api/draft/events`, told once as the stream connects), never on a clock (#548). Returns what stops following.
 */
export function followProposed(id: string): () => void {
  const project = standingIn()
  if (project === null) return () => {}
  return subscribe(DRAFT_EVENTS_PATH, () => void readProposed(), { query: { project, id }, events: [DRAFT_EVENT] })
}

/** Take back one change the agent made: its field goes back to what it was before that change. */
export async function takeBack(change: string): Promise<void> {
  const open = state.open
  if (!open) return
  const got = await post<{ ok: boolean; draft?: Proposed; error?: string }>('/api/draft/take-back', { id: open.id, change })
  if (state.open?.id !== open.id) return
  set({ open: { ...state.open, ...(got.ok && got.draft ? { agent: got.draft } : {}), said: got.ok ? '' : (got.error ?? 'That could not be taken back.') } })
}

/** Ask the host for a conversation that only reads, to prepare this draft. What the person decides in the host's dialog is theirs. */
export async function prepare(call: (body: { service: string; op: string; body: Record<string, unknown> }) => Promise<unknown>, journeyTitle: string, kinds: readonly KindOf[] = []): Promise<void> {
  const open = state.open
  if (!open || open.preparing !== 'no') return
  const { title, brief } = briefFor(open, journeyTitle, kinds)
  set({ open: { ...open, preparing: 'asking', said: '' } })
  let said = ''
  let on = false
  try {
    const answer = serviceCalled(AGENT_TASKS, 'start', await call({ service: AGENT_TASKS, op: 'start', body: { title, brief, prepare: true, draft: { id: open.id, epic: open.epic } } }))
    if (answer.outcome === 'asked' || answer.outcome === 'answered') on = true
    else said = `No agent is preparing it: ${answer.why}`
  } catch (error) {
    said = `No agent is preparing it: ${(error as Error).message || 'Kehikot did not answer.'}`
  }
  if (state.open?.id !== open.id) return
  set({ open: { ...state.open, preparing: on ? 'on' : 'no', said } })
}

/**
 * Close the draft: thrown away, on the server and on the page, and the conversation that was preparing it stopped (it
 * only read: closing it loses nothing kept, and the host asks nothing). Said in one line.
 */
export async function closeDraft(call: (body: { service: string; op: string; body: Record<string, unknown> }) => Promise<unknown>, said = 'The draft was thrown away; nothing was made.'): Promise<void> {
  const open = state.open
  if (!open) return
  set({ open: null, closed: said })
  await post('/api/draft/discard', { id: open.id }).catch(() => null)
  if (open.preparing !== 'no') await call({ service: AGENT_TASKS, op: 'stop', body: { forDraft: open.id } }).catch(() => null)
}

/** For a test: back to nothing open. */
export function resetDraft(): void {
  state = { open: null, closed: '' }
}
