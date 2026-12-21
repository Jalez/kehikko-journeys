import { LIMITS, PART_ID, partFile, slugFrom } from 'kehikot-module-protocol'
import { stepPart } from './src/part.ts'

/**
 * A part of an epic and the one step this app holds for it.
 *
 * ## The model
 *
 * An epic is divided into PARTS: an id, a name, an order. A part is the
 * epic's, not this app's. What this app holds for a part is **one step**, and
 * the step says which part it is the step of in its own `part` field. So a
 * journey has exactly as many steps as its epic has parts, in the same order,
 * and nothing here files, assigns or arranges: writing a step makes its part
 * and removing the step takes the part with it.
 *
 * ## Who keeps the list, and so who this file is for
 *
 * The list of parts is the epic's, and a host from protocol 1.2.0 keeps it in
 * the epic's own file. A host from before that reads it out of this app's
 * record instead: its `groups` — `{ id, heading, refs, files }` — counting a
 * step into a part when the step's `part` names the group's id. `keeper.ts`
 * says which of the two is true of an epic.
 *
 * Everything below the first two functions is for the second case and for
 * nothing else: the record keeps `groups`, one for each step, in the steps'
 * order, held to that by `mirrored` on every write, and each new part's id is
 * made here (`idFor`). A group carries what is the part's and not the step's:
 * its name (`heading`) and, where an earlier version wrote one, the document
 * the part covered (`files`). That document is carried and never set here any
 * more: what a part's document is belongs to whichever module keeps it.
 *
 * Where the host keeps the list none of it runs. A step's `part` is an id the
 * host made, `groups` is left exactly as it is in the record — unread and
 * unwritten — and the only arithmetic is on the steps (`doors.ts`).
 *
 * ## Everything here is arithmetic
 *
 * A record goes in and a record comes out, or a sentence for why not. No file
 * is read and nothing is written, so the store, both doors and the page load
 * the same functions.
 */

/** As much of a step as this file reads. Anything else on it is carried. */
export interface PartStep {
  title?: string
  body?: string
  refs?: string[]
  notes?: string[]
  part?: string
}

/** As much of a group as this file reads. Anything else on it is carried. */
export interface PartGroup {
  heading?: string
  refs?: string[]
  id?: string
  files?: string[]
}

/** As much of a record as this file reads. */
export interface Divided<S extends PartStep = PartStep, G extends PartGroup = PartGroup> {
  steps: S[]
  groups: G[]
  /** Present when the steps are kept somewhere else; see `stepsFrom` in `store.ts`. */
  stepsFrom?: unknown
  /** Headings that were never parts, set aside by `simplified`. Carried. */
  headings?: unknown
}

export type Refused = { ok: false; error: string }

export function shortened(text: string, max = 80): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export const trimmedRefs = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const one of raw) {
    if (typeof one !== 'string') continue
    const ref = one.trim()
    if (ref && !out.includes(ref)) out.push(ref)
  }
  return out
}

/** A group's documents in the protocol's form, once each. */
export function filesOf(group: PartGroup | undefined): string[] {
  const out: string[] = []
  for (const one of Array.isArray(group?.files) ? group.files : []) {
    const file = partFile(one)
    if (file !== null && !out.includes(file)) out.push(file)
  }
  return out
}

/* ------------------------------------------------------------------ *
 * Reading a record that is already simple
 * ------------------------------------------------------------------ */

/** The part a step is the step of: its group, or undefined in a record that is not simple. */
export function partOf<G extends PartGroup>(record: { groups: G[] }, step: PartStep): G | undefined {
  const id = stepPart(step)
  return id === null ? undefined : record.groups.find((group) => group.id === id)
}

/** What a step's part is called: the name somebody gave it, else the step's title. */
export function nameOf(record: { groups: PartGroup[] }, step: PartStep): string {
  return (partOf(record, step)?.heading ?? '').trim() || (step.title ?? '').trim()
}

/** The one document a step's part covers, or null. */
export function fileOf(record: { groups: PartGroup[] }, step: PartStep): string | null {
  return filesOf(partOf(record, step))[0] ?? null
}

/**
 * Whether a part's name was given by a person, as opposed to being the step's
 * title standing in for one. A name that IS the title follows the title when
 * the title is reworded; a given one stays.
 */
export function named(record: { groups: PartGroup[] }, step: PartStep): boolean {
  const heading = (partOf(record, step)?.heading ?? '').trim()
  return heading !== '' && heading !== headingFrom(step.title ?? '')
}

/** A step's title as a part's name: one line, no longer than a host will carry. */
export function headingFrom(title: string): string {
  return title.trim().slice(0, LIMITS.TITLE)
}

/**
 * An id for a new part, from what it is called.
 *
 * A slug of the name, cut at a word and kept short: an id is what a host
 * stores for a pick and what an agent types, and a ninety-character title is
 * neither. `taken` is every id it must not be — the ids in the record and, in
 * a migration, every id the record ever answered to.
 */
export function idFor(said: string, taken: ReadonlySet<string> | readonly string[], at = 1): string {
  const has = taken instanceof Set ? taken : new Set(taken as readonly string[])
  let base = slugFrom(said)
  if (base.length > ID_LENGTH) {
    const cut = base.slice(0, ID_LENGTH)
    const dash = cut.lastIndexOf('-')
    base = (dash >= ID_LENGTH / 2 ? cut.slice(0, dash) : cut).replace(/-+$/, '')
  }
  if (!base || !PART_ID.test(base)) base = `step-${at}`
  let id = base
  for (let n = 2; has.has(id); n += 1) id = `${base}-${n}`
  return id
}

/** How long a made id may be. Shorter than the protocol allows (80), so `-2` always fits. */
const ID_LENGTH = 40

/**
 * Whether a record is already one part to a step.
 *
 * Every step names a part; every part is named by exactly one step; the parts
 * are in the steps' order; a part lists no references of its own and covers at
 * most one document, which no other part covers. A record that is all of that
 * is left exactly as it is by `simplified`.
 */
export function isSimple(record: Divided): boolean {
  const { steps, groups } = record
  if (steps.length !== groups.length) return false
  const ids = new Set<string>()
  const files = new Set<string>()
  for (let i = 0; i < steps.length; i += 1) {
    const group = groups[i] as PartGroup
    const id = group.id
    if (typeof id !== 'string' || !PART_ID.test(id) || ids.has(id)) return false
    if (stepPart(steps[i]) !== id) return false
    ids.add(id)
    if (typeof group.heading !== 'string' || !group.heading.trim()) return false
    if ((group.refs ?? []).length) return false
    const raw = Array.isArray(group.files) ? group.files : []
    if (raw.length > 1) return false
    if (raw.length === 1) {
      const file = partFile(raw[0])
      if (file === null || file !== raw[0] || files.has(file)) return false
      files.add(file)
    }
    if (Object.hasOwn(group, 'files') && raw.length === 0) return false
  }
  return true
}

/** The id each group of the older shape answered to: the protocol's rule, without its limit of thirty-two. */
export function idsOf(groups: readonly PartGroup[]): string[] {
  const taken = new Set<string>()
  return groups.map((group, index) => {
    const heading = typeof group.heading === 'string' ? group.heading.trim().slice(0, LIMITS.TITLE) : ''
    const wanted = typeof group.id === 'string' && PART_ID.test(group.id) ? group.id : slugFrom(heading) || `part-${index + 1}`
    let id = wanted
    for (let n = 2; taken.has(id); n += 1) id = `${wanted.slice(0, 76)}-${n}`
    taken.add(id)
    return id
  })
}
