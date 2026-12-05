import { LIMITS, plainWords } from 'kehikot-module-protocol'

import shipped from './shipped-kinds.json'

/**
 * Kinds of work, as a table a person edits (#75): each kind is a name, the words a step's conversation is told
 * first, a default Done when, and a place in the list. A step names its kind by id (`kind` on the step), an epic
 * may name the kind its steps are made as (`kind` on the journey) and words every step of it keeps to (`keeps`).
 *
 * The table is DATA. Nothing in this app asks which kind a step is to decide anything: the kind's words and its
 * Done when are what a start says (`brief.ts`), and that is all a kind does. Its name is only ever drawn.
 *
 * Kept per project in `<project>/.kehikot/journeys/kinds.json` (`{ dataVersion, kinds }`, `kindsStore.ts`). Until
 * somebody edits it there is no file and the four shipped below are the table, so nothing changes for anyone who
 * never opens it. Pure: the page and the server both read this file.
 */

export interface WorkKind {
  /** What a step names it by: lowercase letters, digits and dashes. Kept when it is renamed. */
  id: string
  /** What it is called, one line. */
  name: string
  /** What a step's conversation is told first, in the person's words. May be empty. */
  words: string
  /** The outcomes a step of this kind is done by, where the step has none of its own. */
  doneWhen: string[]
}

export const KINDS_DATA_VERSION = 1
export const KIND_ID = /^[a-z][a-z0-9-]{0,39}$/
export const KIND_NAME_MOST = 60
export const KIND_WORDS_MOST = 4000
/** At most this many kinds in one project. */
export const KINDS_MOST = 40
/** What every step of an epic keeps to: at most this long. */
export const KEEPS_MOST = 4000


const oneLine = (text: string, most: number): string => plainWords(text).replace(/\s+/g, ' ').trim().slice(0, most)

/** A kind as it is read: one that does not read is left out, never the table. */
function kindIn(value: unknown): WorkKind | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const one = value as Record<string, unknown>
  if (typeof one.id !== 'string' || !KIND_ID.test(one.id) || typeof one.name !== 'string') return null
  const name = oneLine(one.name, KIND_NAME_MOST)
  if (!name) return null
  const words = typeof one.words === 'string' ? plainWords(one.words).trim().slice(0, KIND_WORDS_MOST) : ''
  const doneWhen = Array.isArray(one.doneWhen) ? one.doneWhen.flatMap((text) => (typeof text === 'string' && oneLine(text, LIMITS.PLAN_DONE_TEXT) ? [oneLine(text, LIMITS.PLAN_DONE_TEXT)] : [])).slice(0, LIMITS.PLAN_DONE) : []
  return { id: one.id, name, words, doneWhen }
}

/** The table a file holds, read leniently: each kind once, by id, in the file's order. Null for a file that is not one. */
export function kindsIn(raw: unknown): WorkKind[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const list = (raw as { kinds?: unknown }).kinds
  if (!Array.isArray(list)) return null
  const seen = new Set<string>()
  const out: WorkKind[] = []
  for (const value of list) {
    const one = kindIn(value)
    if (!one || seen.has(one.id)) continue
    seen.add(one.id)
    out.push(one)
  }
  return out.slice(0, KINDS_MOST)
}

/** The kind a step is made as: its own, else its epic's; null for none, or one the table no longer has. */
export function kindOfStep(kinds: readonly WorkKind[], journey: { kind?: unknown }, step: { kind?: unknown }): WorkKind | null {
  const id = typeof step.kind === 'string' && step.kind ? step.kind : typeof journey.kind === 'string' ? journey.kind : ''
  return kinds.find((one) => one.id === id) ?? null
}

/** What every step of an epic keeps to, or empty. */
export function keepsOf(journey: { keeps?: unknown }): string {
  return typeof journey.keeps === 'string' ? plainWords(journey.keeps).trim().slice(0, KEEPS_MOST) : ''
}

/** One edit of the table: a kind written whole (new, or by its id), removed, or moved one place. */
export type KindEdit =
  | { set: { id?: string; name: string; words?: string; doneWhen?: string[] } }
  | { remove: string }
  | { move: string; by: -1 | 1 }

/** An edit as a page or an agent said it, or why it is not one. */
export function kindEditIn(value: unknown): KindEdit | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'An edit is { set }, { remove } or { move, by }.'
  const one = value as Record<string, unknown>
  if (typeof one.remove === 'string') return { remove: one.remove }
  if (typeof one.move === 'string' && (one.by === -1 || one.by === 1)) return { move: one.move, by: one.by }
  const set = one.set
  if (set && typeof set === 'object' && !Array.isArray(set)) {
    const kind = set as Record<string, unknown>
    if (typeof kind.name !== 'string') return 'A kind has a `name`.'
    if (kind.words !== undefined && typeof kind.words !== 'string') return '`words` is text.'
    if (kind.doneWhen !== undefined && (!Array.isArray(kind.doneWhen) || kind.doneWhen.some((text) => typeof text !== 'string'))) return '`doneWhen` is a list of lines.'
    if (kind.id !== undefined && typeof kind.id !== 'string') return '`id` is text.'
    return { set: { name: kind.name, ...(kind.id ? { id: kind.id as string } : {}), ...(kind.words !== undefined ? { words: kind.words as string } : {}), ...(kind.doneWhen ? { doneWhen: kind.doneWhen as string[] } : {}) } }
  }
  return 'An edit is { set }, { remove } or { move, by }.'
}

/** An id of its own for a new kind, out of its name. */
function idFor(name: string, taken: ReadonlySet<string>): string {
  const base = (name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '').slice(0, 32) || 'kind')
  let id = base
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`
  return id
}

export type KindsEdited = { ok: true; kinds: WorkKind[]; said: string; changed: boolean } | { ok: false; error: string }

/** One edit applied to the table. Pure; refuses in words, and says what it did. */
export function editKinds(kinds: readonly WorkKind[], edit: KindEdit): KindsEdited {
  const no = (why: string): KindsEdited => ({ ok: false, error: `${why} Nothing was changed.` })
  if ('remove' in edit) {
    const at = kinds.findIndex((one) => one.id === edit.remove)
    if (at < 0) return no(`There is no kind “${edit.remove}”.`)
    return { ok: true, kinds: kinds.filter((_, i) => i !== at), said: `Removed the kind “${kinds[at]!.name}”.`, changed: true }
  }
  if ('move' in edit) {
    const at = kinds.findIndex((one) => one.id === edit.move)
    if (at < 0) return no(`There is no kind “${edit.move}”.`)
    const to = at + edit.by
    if (to < 0 || to >= kinds.length) return { ok: true, kinds: [...kinds], said: `“${kinds[at]!.name}” is ${edit.by < 0 ? 'first' : 'last'} already.`, changed: false }
    const next = [...kinds]
    next.splice(to, 0, ...next.splice(at, 1))
    return { ok: true, kinds: next, said: `Moved “${kinds[at]!.name}” ${edit.by < 0 ? 'up' : 'down'}.`, changed: true }
  }
  const name = oneLine(edit.set.name, KIND_NAME_MOST + 1)
  if (!name) return no('A kind has a name.')
  if (name.length > KIND_NAME_MOST) return no(`A kind’s name is at most ${KIND_NAME_MOST} characters.`)
  const words = edit.set.words === undefined ? undefined : plainWords(edit.set.words).trim()
  if (words !== undefined && words.length > KIND_WORDS_MOST) return no(`A kind’s words are at most ${KIND_WORDS_MOST} characters.`)
  const doneWhen = edit.set.doneWhen?.map((text) => oneLine(text, LIMITS.PLAN_DONE_TEXT + 1)).filter(Boolean)
  if (doneWhen && doneWhen.length > LIMITS.PLAN_DONE) return no(`A kind has at most ${LIMITS.PLAN_DONE} outcomes.`)
  if (doneWhen?.some((text) => text.length > LIMITS.PLAN_DONE_TEXT)) return no(`An outcome is at most ${LIMITS.PLAN_DONE_TEXT} characters.`)
  const clash = kinds.find((one) => one.name.toLowerCase() === name.toLowerCase() && one.id !== edit.set.id)
  if (clash) return no(`There is a kind called “${clash.name}” already.`)
  if (edit.set.id !== undefined) {
    const at = kinds.findIndex((one) => one.id === edit.set.id)
    if (at < 0) return no(`There is no kind “${edit.set.id}”: leave \`id\` out to add one.`)
    const was = kinds[at]!
    const next: WorkKind = { id: was.id, name, words: words ?? was.words, doneWhen: doneWhen ?? was.doneWhen }
    const changed = JSON.stringify(next) !== JSON.stringify(was)
    return { ok: true, kinds: kinds.map((one, i) => (i === at ? next : one)), said: changed ? `Changed the kind “${name}”.` : `The kind “${name}” already says that.`, changed }
  }
  if (kinds.length >= KINDS_MOST) return no(`A project has at most ${KINDS_MOST} kinds.`)
  const id = idFor(name, new Set(kinds.map((one) => one.id)))
  return { ok: true, kinds: [...kinds, { id, name, words: words ?? '', doneWhen: doneWhen ?? [] }], said: `Added the kind “${name}” (${id}).`, changed: true }
}

/**
 * The four a project starts with, in `shipped-kinds.json`: data, edited like any other kind once a person edits
 * the table. They are only its first rows.
 */
export const SHIPPED_KINDS: readonly WorkKind[] = kindsIn(shipped) ?? []
