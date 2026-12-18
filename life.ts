import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { AGENT_TASKS, LIMITS, callDeclined, callUnavailable, closedSaid, messageSendResult, serviceCalled, slugFrom, type MessagePlace, type ServicesCallResult } from 'kehikot-module-protocol'
import { askHost, projectOnTree } from 'kehikot-module-protocol/serve'

import { listedBy, type Keeper } from './keeper.ts'
import { ID } from './manifest.ts'
import { notAStep, stepOfPart, withoutStep } from './parts.ts'
import { LOCAL_FOLDER, localDir } from './starts.ts'
import {
  NOWHERE,
  escapes,
  held,
  hostEpic,
  isSlug,
  journeyIn,
  journeySchema,
  folderOf,
  makeDir,
  planOf,
  projectOf,
  removeJourney,
  writeJourney,
  type Held,
  type Journey,
  type Step,
} from './store.ts'
import { idsOfKey, isJourneyKey } from './spaces.ts'
import { BY_SAID, MOVED_FROM_MOST, asideOf, isAlone, lineIn, markOf, movedFromOf, type ChangeView } from './src/life.ts'
import { planStepIds, stepPart } from './src/part.ts'
import { changeOutcome, outcomesOf } from './src/doneWhen.ts'

/**
 * A step's life, written (`src/life.ts` has the words and the reading): close with a line and reopen,
 * set aside and resume, move out of its epic and take back, make an epic of a standalone step and take
 * back, drop with a line. One writer for both doors: the page's routes and the MCP tools in `doors.ts`
 * call these, so a refusal is said the same from either.
 *
 * ## Telling the step's conversation
 *
 * Closing, reopening, dropping and making an epic tell the step's conversation, through the host's
 * messages (`messages.tell`, from this server, to the step's place: its epic and its part, and every
 * place it was moved from, where a conversation started for it still is). Nothing here knows which
 * agent runs it or how; any agent module's conversation there is told the same. A dropped step's
 * conversation is also stopped (`agent.tasks.stop`, protocol 2.125.0, `stopped` below) when the drop
 * came with a conversation's token; a host from before that relays no stop, and the conversation is
 * told to stop and close, in words.
 *
 * ## Take back
 *
 * A move and a made epic are kept as a change, in `.kehikot/journeys/local/changes.json` (this
 * computer's, beside `starts.json`, never committed): what the step was where it came from and what it
 * is where it went. Take back puts it back while nothing has happened to it since; once something has,
 * it says so and changes nothing. An agent's change stays offered on the page until it is taken back or
 * put away; a person's own is seen as it is made, and the page offers its Take back once.
 */

export type Where = { position?: number; id?: string }
export type By = 'person' | 'agent'

/** What a step's conversation is to be told, and where it may be. */
export interface Tell {
  places: MessagePlace[]
  body: string
}

export type Lived =
  | { ok: false; error: string; status?: number }
  | { ok: true; journey: Journey; keeper: Keeper; said: string; tell: Tell | null; change: ChangeView | null; stop?: { epic: string; id: string } }

const fail = (error: string, status?: number): Lived => ({ ok: false, error, ...(status ? { status } : {}) })

function opened(project: string | null, slug: string): { ok: false; error: string; status?: number } | { ok: true; store: Held; journey: Journey } {
  if (!isJourneyKey(slug)) return { ok: false, error: 'that is not a journey name' }
  const store = held(project)
  if (store.nowhere) return { ok: false, error: NOWHERE, status: 409 }
  if (store.trouble) return { ok: false, error: store.trouble, status: 409 }
  const journey = journeyIn(store, slug)
  if (!journey) return { ok: false, error: `this project does not hold a journey called "${slug}"`, status: 404 }
  if (planOf(journey).kind === 'elsewhere') return { ok: false, error: `${slug} keeps its steps somewhere this app cannot read, so none of them is changed here.`, status: 409 }
  return { ok: true, store, journey }
}

function stepAt(journey: Journey, where: Where): { at: number } | { error: string } {
  if (where.id) {
    const at = stepOfPart(journey, where.id)
    return at < 0 ? { error: notAStep(journey, where.id) } : { at }
  }
  if (!where.position || where.position > journey.steps.length) {
    return { error: `${journey.slug} has ${journey.steps.length} step${journey.steps.length === 1 ? '' : 's'}; name one by \`step\` (its id) or its 1-based \`position\`.` }
  }
  return { at: where.position - 1 }
}

/** The step's places: where it stands now, and where it stood before it was moved. Only a step in a part has one of its own. */
export function placesOf(slug: string, step: unknown): MessagePlace[] {
  const out: MessagePlace[] = []
  /* The step's space is its journey's space and then its part, at any depth. A message place names `space` with its
     first id as `epic` (protocol 2.89.0); `parts` is said beside them only for a top-level journey, for an older host. */
  const add = (key: string, part: string | null | undefined) => {
    if (!part || !isJourneyKey(key) || !isSlug(part)) return
    const space = [...idsOfKey(key), part]
    if (out.some((one) => one.space?.join('/') === space.join('/'))) return
    out.push({ epic: space[0]!, ...(isSlug(key) ? { parts: [part] } : {}), space })
  }
  add(slug, stepPart(step))
  for (const one of movedFromOf(step)) add(one.epic, one.part)
  return out
}

const who = (by: By): string => (by === 'person' ? 'the person' : 'an agent')

/** The steps with one replaced. */
const withStepAs = (journey: Journey, at: number, step: Step): Journey => ({ ...journey, steps: journey.steps.map((one, i) => (i === at ? step : one)) })

function wrote(written: ReturnType<typeof writeJourney>, said: string, tell: Tell | null = null, change: ChangeView | null = null): Lived {
  if (!written.ok) return fail(written.error)
  return { ok: true, journey: written.journey, keeper: written.keeper, said: `${said}${written.unpublished ? ` ${written.unpublished}` : ''}`, tell, change }
}

/* ------------------------------------------------------------------ close, reopen, set aside */

/** Close a step with a line: done, in the person's (or an agent's) words. Set aside comes off. */
export function closeStep(project: string | null, slug: string, where: Where, says: unknown, by: By, now: Date = new Date()): Lived {
  const line = lineIn(says, true)
  if (!line.ok) return fail(`${line.error} Nothing was closed.`)
  const open = opened(project, slug)
  if (!open.ok) return open
  const found = stepAt(open.journey, where)
  if ('error' in found) return fail(found.error)
  const step = open.journey.steps[found.at]!
  const { aside: _aside, ...rest } = step as Step & { aside?: unknown }
  const marked = { at: now.toISOString(), ...(line.line ? { says: line.line } : {}) }
  const title = step.title
  return wrote(
    writeJourney(project, withStepAs(open.journey, found.at, { ...rest, marked } as Step)),
    `Closed step ${found.at + 1} (“${title}”): “${line.line}”. Reopen brings it back.`,
    { places: placesOf(slug, step), body: `The step “${title}” of ${slug} was closed by ${who(by)}: “${line.line}”. Nothing more is asked of this conversation for it.` },
  )
}

/** Reopen a closed step: the mark comes off, and the step is read as it was. */
export function reopenStep(project: string | null, slug: string, where: Where, by: By): Lived {
  const open = opened(project, slug)
  if (!open.ok) return open
  const found = stepAt(open.journey, where)
  if ('error' in found) return fail(found.error)
  const step = open.journey.steps[found.at]!
  if (!markOf(step)) return { ok: true, journey: open.journey, keeper: keeperIn(open.store, slug), said: `Step ${found.at + 1} (“${step.title}”) is not closed.`, tell: null, change: null }
  const { marked: _marked, ...rest } = step as Step & { marked?: unknown }
  return wrote(
    writeJourney(project, withStepAs(open.journey, found.at, rest as Step)),
    `Reopened step ${found.at + 1} (“${step.title}”).`,
    { places: placesOf(slug, step), body: `The step “${step.title}” of ${slug} was reopened by ${who(by)}: it is not done after all.` },
  )
}

/** Set a step aside (nobody's turn, for now), or resume it. A closed step is reopened first. */
export function setAside(project: string | null, slug: string, where: Where, aside: boolean, now: Date = new Date()): Lived {
  const open = opened(project, slug)
  if (!open.ok) return open
  const found = stepAt(open.journey, where)
  if ('error' in found) return fail(found.error)
  const step = open.journey.steps[found.at]!
  const keeper = keeperIn(open.store, slug)
  const same = (said: string): Lived => ({ ok: true, journey: open.journey, keeper, said, tell: null, change: null })
  if (aside) {
    if (markOf(step)) return fail(`Step ${found.at + 1} (“${step.title}”) is closed, which is more than set aside. Reopen it first. Nothing was changed.`)
    if (asideOf(step)) return same(`Step ${found.at + 1} (“${step.title}”) is set aside already.`)
    return wrote(writeJourney(project, withStepAs(open.journey, found.at, { ...step, aside: { at: now.toISOString() } } as Step)), `Set step ${found.at + 1} (“${step.title}”) aside: nobody’s turn, for now.`)
  }
  if (!(step as { aside?: unknown }).aside) return same(`Step ${found.at + 1} (“${step.title}”) is not set aside.`)
  const { aside: _aside, ...rest } = step as Step & { aside?: unknown }
  return wrote(writeJourney(project, withStepAs(open.journey, found.at, rest as Step)), `Resumed step ${found.at + 1} (“${step.title}”).`)
}

function keeperIn(store: Held, slug: string): Keeper {
  return Object.hasOwn(store.keepers, slug) ? (store.keepers[slug] ?? { by: 'journeys' }) : { by: 'journeys' }
}

/** The journey without the step at `at`: its part goes with it where this app keeps the list. */
const without = (journey: Journey, at: number, keeper: Keeper): Journey =>
  keeper.by === 'host' ? { ...journey, steps: journey.steps.filter((_, i) => i !== at) } : withoutStep(journey, at)

const partStaysSaid = (keeper: Keeper, slug: string, id: string | null): string =>
  keeper.by === 'host' && listedBy(keeper, id) ? ` Its part (${id}) is still listed in ${slug}: the host keeps that list, and a part is removed there.` : ''

/* ------------------------------------------------------------------ drop */

/** Drop a step with a line: it goes, and its conversation is told to stop and close. */
export function dropStep(project: string | null, slug: string, where: Where, says: unknown, by: By): Lived {
  const line = lineIn(says, true)
  if (!line.ok) return fail(`${line.error} Nothing was dropped.`)
  const open = opened(project, slug)
  if (!open.ok) return open
  const found = stepAt(open.journey, where)
  if ('error' in found) return fail(found.error)
  const step = open.journey.steps[found.at]!
  const keeper = keeperIn(open.store, slug)
  const stop = { epic: slug, id: planStepIds(open.journey.steps)[found.at]! }
  const out = wrote(
    writeJourney(project, without(open.journey, found.at, keeper)),
    `Dropped step ${found.at + 1} (“${step.title}”): “${line.line}”.${partStaysSaid(keeper, slug, stepPart(step))}`,
    {
      places: placesOf(slug, step),
      body: `The step “${step.title}” of ${slug} was dropped by ${who(by)}: “${line.line}”. Stop working on it and close this conversation: there is nothing left for it to do.`,
    },
  )
  return out.ok ? { ...out, stop } : out
}

/* ------------------------------------------------------------------ the changes that can be taken back */

export const CHANGES_FILE = 'changes.json'
const CHANGES_VERSION = 1
/** How many are kept; the oldest goes first. */
export const CHANGES_KEPT = 20

type Moved = { id: string; at: string; by: By; kind: 'moved'; title: string; from: string; to: string; made: boolean; position: number; was: unknown; landed: unknown; seen?: boolean }
type Made = { id: string; at: string; by: By; kind: 'epic'; title: string; slug: string; after: string; seen?: boolean }
/** What a step's own conversation did to it through a caller-step tool (`stepTools.ts`), 1.24.0. `step` is its id in the plan; `value` the ref, the note's words or the outcome's id. */
export type StepDid = 'linked' | 'unlinked' | 'noted' | 'ticked'
type Did = { id: string; at: string; by: By; kind: 'step'; did: StepDid; title: string; slug: string; step: string; value: string; label?: string; seen?: boolean }
/** A follow-up step a conversation made: at the end of `slug`, or (`alone`) as a journey of its own; `landed` is the step as written. */
type Created = { id: string; at: string; by: By; kind: 'created'; title: string; slug: string; alone: boolean; landed: unknown; seen?: boolean }
/**
 * An edit of the project's kinds of work (`kindsStore.ts`, #75): the table as it was (`before`, null when there was
 * no file and the shipped four were the table) and as the edit left it (`after`, `stable`). Taken back by
 * `takeBackKinds`, while the table is still as the edit left it.
 */
export type KindsChanged = { id: string; at: string; by: By; kind: 'kinds'; title: string; said: string; before: unknown; after: string; seen?: boolean }
/**
 * A journey an agent began with `create_journey` (Jalez/kehikko#734): `after` is the record as it was begun (`stable`).
 * Taken back — the journey removed — only while it is still exactly that; once anything has happened in it, it is the
 * person's, and no door removes it.
 */
type Begun = { id: string; at: string; by: By; kind: 'begun'; title: string; slug: string; after: string; seen?: boolean }
export type Change = Moved | Made | Did | Created | KindsChanged | Begun

const DIDS: readonly StepDid[] = ['linked', 'unlinked', 'noted', 'ticked']

/** Whether a change is about one journey: the page and an agent are shown the ones that are. */
export function touches(change: Change, slug: string): boolean {
  /* The kinds are the project's, not one journey's: they are offered in Settings › Kinds. */
  if (change.kind === 'kinds') return false
  return change.kind === 'moved' ? change.from === slug || change.to === slug : change.slug === slug
}

/** The same value, said the same way whatever order its keys were written in. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as object).sort().filter((key) => (value as Record<string, unknown>)[key] !== undefined).map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function changesPath(project: string | null): { path: string; root: string } | { why: string } {
  const root = projectOf(project)
  const made = makeDir(project)
  if (made.trouble || made.dir === null || root === null) return { why: made.trouble ?? NOWHERE }
  const local = localDir(root, made.dir)
  if ('why' in local) return { why: local.why }
  const path = join(local.dir, CHANGES_FILE)
  const out = existsSync(path) ? escapes(root, path) : null
  return out ? { why: out } : { path, root }
}

function changeIn(value: unknown): Change | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const one = value as Record<string, unknown>
  if (typeof one.id !== 'string' || typeof one.at !== 'string' || (one.by !== 'person' && one.by !== 'agent') || typeof one.title !== 'string') return null
  if (one.kind === 'moved' && typeof one.from === 'string' && typeof one.to === 'string' && typeof one.position === 'number') return one as unknown as Moved
  if (one.kind === 'epic' && typeof one.slug === 'string' && typeof one.after === 'string') return one as unknown as Made
  if (one.kind === 'begun' && typeof one.slug === 'string' && typeof one.after === 'string') return one as unknown as Begun
  if (one.kind === 'step' && DIDS.includes(one.did as StepDid) && typeof one.slug === 'string' && typeof one.step === 'string' && typeof one.value === 'string') return one as unknown as Did
  if (one.kind === 'created' && typeof one.slug === 'string' && typeof one.alone === 'boolean') return one as unknown as Created
  if (one.kind === 'kinds' && typeof one.said === 'string' && typeof one.after === 'string') return one as unknown as KindsChanged
  return null
}

/** Every change kept for this project, oldest first. Never throws and never writes. */
export function changesOf(project: string | null): Change[] {
  try {
    /* Found without making anything: a read writes nothing, not even the folder it would read from. */
    const root = projectOf(project)
    const dir = root === null ? null : folderOf(root)
    if (root === null || dir === null) return []
    const path = join(dir, LOCAL_FOLDER, CHANGES_FILE)
    if (!existsSync(path) || escapes(root, path)) return []
    const whole = JSON.parse(readFileSync(path, 'utf8')) as { changes?: unknown }
    return Array.isArray(whole.changes) ? whole.changes.flatMap((one) => changeIn(one) ?? []) : []
  } catch {
    return []
  }
}

/** Keep the list as given; null when kept, else why not. */
function keepChanges(project: string | null, changes: readonly Change[]): string | null {
  try {
    const at = changesPath(project)
    if ('why' in at) return at.why
    const temporary = `${at.path}.${process.pid}.tmp`
    rmSync(temporary, { force: true })
    writeFileSync(temporary, `${JSON.stringify({ version: CHANGES_VERSION, changes: changes.slice(-CHANGES_KEPT) }, null, 2)}\n`, { flag: 'wx' })
    renameSync(temporary, at.path)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/** A change in words, as the page and an agent read it. */
export function changeSaid(change: Change): string {
  const by = BY_SAID[change.by]
  if (change.kind === 'kinds') return `${by}: ${change.said}`
  if (change.kind === 'epic') return `${by} made “${change.title}” an epic.`
  if (change.kind === 'begun') return `${by} began the journey of ${change.slug || 'Root'}, “${change.title}”.`
  if (change.kind === 'created') return change.alone ? `${by} made the step “${change.title}”, standing alone.` : `${by} added the step “${change.title}” to ${change.slug}.`
  if (change.kind === 'step') {
    if (change.did === 'linked') return `${by} linked ${change.value} to “${change.title}”.`
    if (change.did === 'unlinked') return `${by} took ${change.value} off “${change.title}”.`
    if (change.did === 'noted') return `${by} noted on “${change.title}”: ${change.value}`
    return `${by} ticked “${change.label ?? change.value}” on “${change.title}”.`
  }
  return change.made ? `${by} moved “${change.title}” out of ${change.from} to stand alone.` : `${by} moved “${change.title}” from ${change.from} to ${change.to}.`
}

const viewOf = (change: Change): ChangeView => ({ id: change.id, kind: change.kind, by: change.by, at: change.at, said: changeSaid(change), seen: change.seen === true })

/** The changes that touch one journey, oldest first, as the page is handed them. */
export function changesFor(project: string | null, slug: string): ChangeView[] {
  return changesOf(project)
    .filter((one) => touches(one, slug))
    .map(viewOf)
}

export function keepChange(project: string | null, change: Change): { view: ChangeView; unkept: string } {
  const why = keepChanges(project, [...changesOf(project), change])
  return { view: viewOf(change), unkept: why ? ` It cannot be taken back: that it happened could not be kept (${why}).` : '' }
}

export const newId = (): string => randomBytes(6).toString('hex')

/* ------------------------------------------------------------------ move out */

/** A slug of its own for a step that stands alone: out of its title, unlike every journey's and every epic's the host keeps. */
export function aloneSlug(project: string | null, store: Held, title: string): string {
  const base = (slugFrom(title).slice(0, 60).replace(/-+$/, '') || 'step').replace(/[^a-z0-9-]/g, '')
  let slug = base || 'step'
  for (let n = 2; Object.hasOwn(store.journeys, slug) || hostEpic(project, slug).found !== 'none' || !isSlug(slug); n += 1) slug = `${base || 'step'}-${n}`
  return slug
}

/** What an agent is told when it lets a step stand alone on the tree of spaces without naming the space for it. */
const ALONE_ON_TREE =
  'On the tree of spaces a step stands alone in a space of its own, at Root, and only Kehikot makes a space: make one for '
  + 'it first (the kehikko door’s edit_space), then pass its path as `into`. The person’s Stand alone on the page does both.'

/** Where a step stands alone: the key of the space Kehikot made for it on the tree, or a slug of its own in a flat project. */
function aloneAt(project: string | null, store: Held, from: string, title: string, into: string | undefined): { slug: string } | { error: string } {
  if (!projectOnTree(project)) return { slug: aloneSlug(project, store, title) }
  if (into === undefined || into === '') return { error: ALONE_ON_TREE }
  if (!isJourneyKey(into)) return { error: '`into` is a path of space ids, such as ["refunds"].' }
  if (into === from) return { error: `The step is in ${from} already.` }
  if (journeyIn(store, into)) return { error: `The space ${into} has a journey already: move the step to the end of it with \`to\`, or have a space made for it alone.` }
  return { slug: into }
}

/**
 * Move a step out of its journey: to the end of another (`to.slug`), or to stand alone (`to.alone`). On the
 * tree of spaces a journey is a space's, so a step stands alone in a space of its own that Kehikot made for it
 * (`to.into`, its key: one with no journey yet); in a project kept the flat way, under a slug made from its title. It
 * keeps its words, refs, notes, outcomes and the person's marks; what only meant something where it
 * was — what it was under or after, the gates of that journey, its phase — stays behind. Its part goes
 * with it where this app keeps the lists; where the host keeps the list it lands in no part.
 */
export function moveOut(project: string | null, slug: string, where: Where, to: { slug?: string; alone?: boolean; into?: string }, by: By, now: Date = new Date()): Lived {
  const open = opened(project, slug)
  if (!open.ok) return open
  const found = stepAt(open.journey, where)
  if ('error' in found) return fail(found.error)
  const from = open.journey
  const step = from.steps[found.at]!
  const fromKeeper = keeperIn(open.store, slug)

  let target: Journey
  let made = false
  if (to.alone) {
    const at = aloneAt(project, open.store, slug, step.title, to.into)
    if ('error' in at) return fail(`${at.error} Nothing was moved.`)
    const made_ = journeySchema.safeParse({ slug: at.slug, title: step.title, alone: true, steps: [] })
    if (!made_.success) return fail('A journey of its own could not be made for that step. Nothing was moved.')
    target = made_.data
    made = true
  } else {
    const into = typeof to.slug === 'string' ? to.slug : ''
    if (!into) return fail('Where to? Pass `to`, the slug of another journey, or `alone: true` to let it stand alone. Nothing was moved.')
    if (into === slug) return fail(`The step is in ${slug} already. To move it within the journey, use move_step. Nothing was moved.`)
    const there = opened(project, into)
    if (!there.ok) return fail(`${there.error} Nothing was moved.`, there.status)
    target = there.journey
  }
  const targetKeeper: Keeper = made ? { by: 'journeys' } : keeperIn(open.store, target.slug)
  const { under: _under, after: _after, blockedBy: _blockedBy, phase: _phase, part: _part, movedFrom: _movedFrom, ...kept } = step as Step & Record<string, unknown>
  const part = stepPart(step)
  const movedFrom = [...movedFromOf(step), { epic: slug, ...(part ? { part } : {}) }].slice(-MOVED_FROM_MOST)
  const landing = { ...kept, ...(part && targetKeeper.by !== 'host' ? { part } : {}), movedFrom } as Step

  const into = writeJourney(project, { ...target, steps: [...target.steps, landing] })
  if (!into.ok) return fail(`${into.error} Nothing was moved.`)
  const landed = into.journey.steps[into.journey.steps.length - 1]
  const out = writeJourney(project, without(from, found.at, fromKeeper))
  if (!out.ok) {
    /* The step is in both now; it is taken out of where it was going, so it is in one. */
    if (made) removeJourney(project, into.journey.slug)
    else writeJourney(project, { ...into.journey, steps: into.journey.steps.slice(0, -1) })
    return fail(`${out.error} Nothing was moved.`)
  }
  const change: Moved = { id: newId(), at: now.toISOString(), by, kind: 'moved', title: step.title, from: slug, to: into.journey.slug, made, position: found.at, was: step, landed, ...(by === 'person' ? { seen: true } : {}) }
  const kept_ = keepChange(project, change)
  const where_ = made ? `to stand alone, as ${into.journey.slug}` : `to the end of ${into.journey.slug}`
  const noPart = part && targetKeeper.by === 'host' ? ` It is in no part of ${into.journey.slug}: the host keeps that list; a part is added there, then given to the step.` : ''
  return {
    ok: true,
    journey: out.journey,
    keeper: out.keeper,
    said: `Moved step ${found.at + 1} (“${step.title}”) out of ${slug} ${where_}.${partStaysSaid(fromKeeper, slug, part)}${noPart}${kept_.unkept}`,
    tell: null,
    change: kept_.view,
  }
}

/* ------------------------------------------------------------------ a journey begun */

/**
 * Keep that a journey was just begun, as it is on disk now, so `take_back` can remove it while nothing has happened in
 * it (Jalez/kehikko#734: an agent that began one in the wrong space had no way to take it back). The change and why it
 * could not be kept, in words.
 */
export function journeyBegun(project: string | null, slug: string, by: By, now: Date = new Date()): { view: ChangeView; unkept: string } | null {
  const journey = journeyIn(held(project), slug)
  if (!journey) return null
  const change: Begun = { id: newId(), at: now.toISOString(), by, kind: 'begun', title: journey.title, slug, after: stable(journey), ...(by === 'person' ? { seen: true } : {}) }
  return keepChange(project, change)
}

/* ------------------------------------------------------------------ make an epic */

/** Make an epic of a standalone step: it stays its first step, and its conversation is told it manages the epic now. */
export function makeEpic(project: string | null, slug: string, by: By, now: Date = new Date()): Lived {
  const open = opened(project, slug)
  if (!open.ok) return open
  const journey = open.journey
  if (!isAlone(journey)) return fail(`${slug} is an epic already: only a step that stands alone is made one.`)
  const { alone: _alone, ...rest } = journey as Journey & { alone?: unknown }
  const written = writeJourney(project, rest as Journey)
  if (!written.ok) return fail(written.error)
  const after = stable(journeyIn(held(project), slug))
  const change: Made = { id: newId(), at: now.toISOString(), by, kind: 'epic', title: journey.title, slug, after, ...(by === 'person' ? { seen: true } : {}) }
  const kept = keepChange(project, change)
  const step = journey.steps[0]
  const places = step ? placesOf(slug, step) : []
  return {
    ok: true,
    journey: written.journey,
    keeper: written.keeper,
    said: `Made “${journey.title}” an epic (${slug}). Take back puts it back as a step while nothing has happened in it.${kept.unkept}`,
    tell: {
      places,
      body: `“${journey.title}” is an epic now (${slug}), and this conversation is its manager: read it with get_journey, shape its steps with set_step, and start them with start_step.`,
    },
    change: kept.view,
  }
}

/* ------------------------------------------------------------------ take back, put away */

/** Take back one change, while nothing has happened since. The journey answered is the one the page is on, when it still is. */
export function takeBack(project: string | null, id: string, on: string | null): Lived {
  const all = changesOf(project)
  const change = all.find((one) => one.id === id)
  if (!change) return fail('That change is no longer kept, so there is nothing to take back.', 404)
  const store = held(project)
  if (store.nowhere) return fail(NOWHERE, 409)
  if (store.trouble) return fail(store.trouble, 409)
  const forget = () => keepChanges(project, all.filter((one) => one.id !== id))

  /* Taken back where the kinds are (`takeBackKinds`), which answers with the table and no journey. */
  if (change.kind === 'kinds') return fail('That change is to the kinds of work: it is taken back in Settings › Kinds, or with `take_back` at the door.', 409)

  if (change.kind === 'step' || change.kind === 'created') {
    const out = change.kind === 'step' ? undoDid(project, store, change) : undoCreated(project, store, change)
    if (out.ok) forget()
    return out
  }

  if (change.kind === 'begun') {
    const journey = journeyIn(store, change.slug)
    const name = change.slug || 'Root'
    if (!journey) return fail(`The journey of ${name} is no longer here, so there was nothing to take back.`, 404)
    if (stable(journey) !== change.after) {
      return fail(`Something has happened in the journey of ${name} since it was begun, so it stays: it is the person’s now, and only a person removes it. Nothing was taken back.`, 409)
    }
    const why = removeJourney(project, change.slug)
    if (why) return fail(`${why} Nothing was taken back.`)
    forget()
    return { ok: true, journey, keeper: { by: 'journeys' }, said: `Took back: the journey of ${name}, “${change.title}”, is gone.`, tell: null, change: null }
  }

  if (change.kind === 'epic') {
    const journey = journeyIn(store, change.slug)
    if (!journey) return fail(`${change.slug} is no longer here, so it was not taken back.`, 404)
    if (stable(journey) !== change.after) return fail(`Something has happened in ${change.slug} since it was made an epic, so it is still one: nothing was taken back.`, 409)
    const written = writeJourney(project, { ...journey, alone: true } as Journey)
    if (!written.ok) return fail(written.error)
    forget()
    return { ok: true, journey: written.journey, keeper: written.keeper, said: `Took back: “${change.title}” is a step that stands alone again.`, tell: null, change: null }
  }

  const there = journeyIn(store, change.to)
  const at = there ? there.steps.findIndex((one) => stable(one) === stable(change.landed)) : -1
  if (!there || at < 0) return fail(`“${change.title}” has changed in ${change.to} since it was moved, so it was not taken back. Move it yourself if it should go back.`, 409)
  const from = journeyIn(store, change.from)
  if (!from) return fail(`${change.from} is no longer here, so “${change.title}” was not taken back.`, 404)
  const steps = [...from.steps]
  steps.splice(Math.min(change.position, steps.length), 0, change.was as Step)
  const back = writeJourney(project, { ...from, steps })
  if (!back.ok) return fail(`${back.error} Nothing was taken back.`)
  const gone = change.made && there.steps.length === 1 && isAlone(there) ? removeJourney(project, there.slug) : null
  const left = change.made && there.steps.length === 1 && isAlone(there) ? null : writeJourney(project, without(there, at, keeperIn(store, there.slug)))
  const trouble = gone ?? (left && !left.ok ? left.error : null)
  forget()
  const answered = on === change.to && left?.ok ? left : back
  return {
    ok: true,
    journey: answered.journey,
    keeper: answered.keeper,
    said: `Took back: “${change.title}” is in ${change.from} again.${trouble ? ` It is also still in ${change.to}: ${trouble}` : ''}`,
    tell: null,
    change: null,
  }
}

/** Take back what a step's conversation did to it, while it is still as it left it. */
function undoDid(project: string | null, store: Held, change: Did): Lived {
  const journey = journeyIn(store, change.slug)
  const at = journey ? planStepIds(journey.steps).indexOf(change.step) : -1
  if (!journey || at < 0) return fail(`“${change.title}” is no longer in ${change.slug}, so nothing was taken back.`, 404)
  const step = journey.steps[at]!
  const done = (next: Step, said: string): Lived => wrote(writeJourney(project, withStepAs(journey, at, next)), said)
  if (change.did === 'linked') {
    if (!step.refs.includes(change.value)) return fail(`${change.value} is no longer linked to “${change.title}”, so there was nothing to take back.`, 409)
    return done({ ...step, refs: step.refs.filter((one) => one !== change.value) }, `Took back: ${change.value} is no longer linked to “${change.title}”.`)
  }
  if (change.did === 'unlinked') {
    if (step.refs.includes(change.value)) return fail(`${change.value} is linked to “${change.title}” again already, so there was nothing to take back.`, 409)
    return done({ ...step, refs: [...step.refs, change.value] }, `Took back: ${change.value} is linked to “${change.title}” again.`)
  }
  if (change.did === 'noted') {
    const place = step.notes.lastIndexOf(change.value)
    if (place < 0) return fail(`That note is no longer on “${change.title}”, so there was nothing to take back.`, 409)
    return done({ ...step, notes: step.notes.filter((_, i) => i !== place) }, `Took back the note on “${change.title}”.`)
  }
  const outcome = outcomesOf(step).find((one) => one.id === change.value)
  if (!outcome?.done) return fail(`“${change.label ?? change.value}” is not ticked any more, so there was nothing to take back.`, 409)
  const unticked = changeOutcome(step, { tick: change.value, done: false })
  if (!unticked.ok) return fail(`${unticked.error} Nothing was taken back.`)
  return done(unticked.step, `Took back: “${outcome.text}” is not ticked.`)
}

/** Take back a follow-up step a conversation made, while nothing has happened to it since. */
function undoCreated(project: string | null, store: Held, change: Created): Lived {
  const journey = journeyIn(store, change.slug)
  if (!journey) return fail(`${change.slug} is no longer here, so nothing was taken back.`, 404)
  const at = journey.steps.findIndex((one) => stable(one) === stable(change.landed))
  if (at < 0) return fail(`“${change.title}” has changed since it was made, so it stays: nothing was taken back.`, 409)
  if (change.alone && isAlone(journey) && journey.steps.length === 1) {
    const why = removeJourney(project, change.slug)
    if (why) return fail(`${why} Nothing was taken back.`)
    return { ok: true, journey, keeper: { by: 'journeys' }, said: `Took back: the step “${change.title}” is gone.`, tell: null, change: null }
  }
  return wrote(writeJourney(project, without(journey, at, keeperIn(store, change.slug))), `Took back: the step “${change.title}” is gone from ${change.slug}.`)
}

/** Forget one change: it was taken back. Null when it was, else why not. */
export function forgetChange(project: string | null, id: string): string | null {
  return keepChanges(project, changesOf(project).filter((one) => one.id !== id))
}

/** Put a change away: it is no longer offered on the page. It can still be taken back by its id. */
export function putAway(project: string | null, id: string): string | null {
  const all = changesOf(project)
  if (!all.some((one) => one.id === id)) return null
  return keepChanges(project, all.map((one) => (one.id === id ? { ...one, seen: true } : one)))
}

/* ------------------------------------------------------------------ telling */

export interface Teller {
  /** Tell every conversation at a place, from this server, through the host. */
  tell: (project: string, place: MessagePlace, body: string) => Promise<{ ok: boolean; why: string }>
}

/** How this server tells; a test stands another in. The host's `messages.tell`, with the project named. */
export const TELL: Teller = {
  async tell(project, place, body) {
    const asked = await askHost('messages.tell', { to: { place }, body: body.slice(0, LIMITS.MESSAGE_BODY), kind: 'note' }, { module: ID, project })
    if (!asked.ok) return { ok: false, why: asked.why }
    const read = messageSendResult.safeParse(asked.data)
    if (!read.success) return { ok: false, why: 'Kehikot answered with something that is not an answer to it.' }
    return read.data.outcome === 'sent' ? { ok: true, why: '' } : { ok: false, why: read.data.why || 'Kehikot declined, and did not say why.' }
  },
}

/** Tell the step's conversation, and say what came of it in a sentence (empty when there was nothing to tell). Never throws. */
export async function told(project: string, tell: Tell | null, teller: Teller = TELL): Promise<string> {
  if (!tell) return ''
  if (!tell.places.length) return ' It is in no part, so no conversation of its own was told.'
  const why: string[] = []
  let sent = 0
  for (const place of tell.places) {
    const out = await teller.tell(project, place, tell.body).catch((error: unknown) => ({ ok: false, why: error instanceof Error ? error.message : String(error) }))
    if (out.ok) sent += 1
    else if (!why.includes(out.why)) why.push(out.why)
  }
  if (sent) return ' Its conversation was told.'
  return ` Its conversation could not be told: ${why.join(' ')}`
}

/* ------------------------------------------------------------------ stopping a dropped step's conversation */

/** What a stop came to; `tooOld`: the host does not answer `services.call` at all. */
export type Stop = ServicesCallResult & { tooOld?: boolean }

export interface Stopper {
  /** Ask the host to stop the conversation this module started for a step (`agent.tasks.stop`, 2.125.0), for the conversation the token names. */
  stop: (project: string, token: string, forStep: { epic: string; id: string }) => Promise<Stop>
}

/** How this server asks; a test stands another in. */
export const STOP: Stopper = {
  async stop(project, token, forStep) {
    const asked = await askHost('services.call', { service: AGENT_TASKS, op: 'stop', body: { forStep }, token }, { module: ID, project, timeoutMs: LIMITS.SERVICE_CALL_MS })
    if (asked.ok) return serviceCalled(AGENT_TASKS, 'stop', asked.data)
    if (asked.declined === 'host-too-old') return { ...callDeclined(asked.why), tooOld: true }
    return asked.refused === 'grant' ? callDeclined(asked.why) : callUnavailable(asked.why)
  },
}

/** Whether a stop came to nothing because the host is from before 2.125.0: it relays no stop, or no call at all. */
export const stopTooOld = (said: Stop): boolean => said.tooOld === true || (said.outcome === 'declined' && said.why === closedSaid(AGENT_TASKS, 'stop'))

/**
 * Stop a dropped step's conversation, and say what came of it in a sentence. Empty when there is nothing to
 * add to what telling it already said: no token to ask with, or a host from before 2.125.0, which is told the
 * dropped step in words only (`told`). Never throws.
 */
export async function stopped(project: string, token: string | null, forStep: { epic: string; id: string } | undefined, stopper: Stopper = STOP): Promise<string> {
  if (!token || !forStep) return ''
  const said: Stop = await stopper.stop(project, token, forStep).catch((error: unknown) => callUnavailable(error instanceof Error ? error.message : String(error)))
  if (said.outcome === 'answered') {
    const { outcome, why } = (said.answer ?? {}) as { outcome?: string; why?: string }
    if (outcome === 'stopped') return ` ${why || 'Its conversation was stopped.'}`
    return ` Its conversation was not stopped: ${why || 'Kehikot did not say why.'}`
  }
  if (stopTooOld(said)) return ''
  if (said.outcome === 'asked') return ' Kehikot asks the person whether to stop its conversation.'
  if (said.outcome === 'declined') return ` Its conversation was not stopped: ${said.why}`
  return ` Its conversation could not be stopped: ${said.why}`
}
