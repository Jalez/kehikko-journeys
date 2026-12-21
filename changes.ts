import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { LOCAL_FOLDER, localDir } from './starts.ts'
import { NOWHERE, escapes, folderOf, makeDir, projectOf } from './store.ts'
import { BY_SAID, type ChangeView } from './src/life.ts'

export type By = 'person' | 'agent'

/* ------------------------------------------------------------------ the changes that can be taken back */

export const CHANGES_FILE = 'changes.json'
const CHANGES_VERSION = 1
/** How many are kept; the oldest goes first. */
export const CHANGES_KEPT = 20

export type Moved = { id: string; at: string; by: By; kind: 'moved'; title: string; from: string; to: string; made: boolean; position: number; was: unknown; landed: unknown; seen?: boolean }
export type Made = { id: string; at: string; by: By; kind: 'epic'; title: string; slug: string; after: string; seen?: boolean }
/** What a step's own conversation did to it through a caller-step tool (`stepTools.ts`), 1.24.0. `step` is its id in the plan; `value` the ref, the note's words or the outcome's id. */
export type StepDid = 'linked' | 'unlinked' | 'noted' | 'ticked'
export type Did = { id: string; at: string; by: By; kind: 'step'; did: StepDid; title: string; slug: string; step: string; value: string; label?: string; seen?: boolean }
/** A follow-up step a conversation made: at the end of `slug`, or (`alone`) as a journey of its own; `landed` is the step as written. */
export type Created = { id: string; at: string; by: By; kind: 'created'; title: string; slug: string; alone: boolean; landed: unknown; seen?: boolean }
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
export type Begun = { id: string; at: string; by: By; kind: 'begun'; title: string; slug: string; after: string; seen?: boolean }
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
export function keepChanges(project: string | null, changes: readonly Change[]): string | null {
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
