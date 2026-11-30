import { LIMITS, PLAN_ID, planDoneSchema, type PlanDone } from 'kehikot-module-protocol'

/**
 * "Done when": the outcomes that say what a step is for (`doneWhen`, protocol 2.116.0), kept on the
 * step in `journeys.json` and published with it in `steps.json`. Pure, and shared by the page and the
 * server.
 *
 * Ticking one completes nothing, not even the last one: nothing here reads a tick as a step's state,
 * and `statusOf`, `doneOf` and `nextStep` never look at them.
 *
 * Read leniently, as the protocol's `planIn` reads them: an entry that is no outcome is left out, the
 * first of two ids is kept, and the twenty-first is not read. Written entry by entry: a change touches
 * the entry it names, and one this version cannot read stays where it is in the file.
 */

export type Outcome = PlanDone

const objectOf = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null)
const listOf = (step: object | null | undefined): unknown[] => {
  const raw = (step as { doneWhen?: unknown } | null | undefined)?.doneWhen
  return Array.isArray(raw) ? raw : []
}

/** The places in the stored list that are an outcome, with each as it is read. */
function read(list: readonly unknown[]): { at: number; one: Outcome }[] {
  const out: { at: number; one: Outcome }[] = []
  for (const [at, entry] of list.entries()) {
    if (out.length >= LIMITS.PLAN_DONE) break
    const had = objectOf(entry)
    const parsed = planDoneSchema.safeParse(had ? { ...had, done: had.done === true } : entry)
    if (parsed.success && !out.some(({ one }) => one.id === parsed.data.id)) out.push({ at, one: parsed.data })
  }
  return out
}

/** A step's outcomes, in order; `[]` when it keeps no list. */
export function outcomesOf(step: object | null | undefined): Outcome[] {
  return read(listOf(step)).map(({ one }) => one)
}

/** Why a sentence is not an outcome's, or null. Nothing is clipped: what is kept is what was written. */
export function outcomeRefused(text: unknown): string | null {
  if (typeof text !== 'string' || !text.trim()) return 'An outcome is a sentence: what is true when it is done.'
  if (text.trim().length > LIMITS.PLAN_DONE_TEXT) return `An outcome is at most ${LIMITS.PLAN_DONE_TEXT} characters, and that one is ${text.trim().length}.`
  return planDoneSchema.safeParse({ id: 'x', text }).success ? null : 'An outcome is one line of text.'
}

/** An id for a new outcome: out of its words, and unlike any of `taken`. */
function idFor(text: string, taken: readonly string[]): string {
  const said = text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
  const base = PLAN_ID.test(said) ? said : 'outcome'
  let id = base
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`
  return id
}

/** Every id the stored list uses, readable or not, so a new one never meets it. */
const taken = (list: readonly unknown[]): string[] => list.flatMap((entry) => (typeof objectOf(entry)?.id === 'string' ? [objectOf(entry)!.id as string] : []))

/** One change a person makes to a step's list. */
export type OutcomeChange =
  | { add: string }
  | { edit: string; text: string }
  | { tick: string; done: boolean }
  | { move: string; by: -1 | 1 }
  | { remove: string }

type Changed<S> = { ok: false; error: string } | { ok: true; step: S; said: string }

/** A step with its list replaced; with nothing left in it the step keeps no list at all. */
function withList<S extends object>(step: S, list: unknown[]): S {
  if (list.length) return { ...step, doneWhen: list }
  const { doneWhen: _doneWhen, ...rest } = step as S & { doneWhen?: unknown }
  return rest as S
}

/** A step with one change made to its list, or why not. */
export function changeOutcome<S extends object>(step: S, change: OutcomeChange): Changed<S> {
  const list = listOf(step)
  const here = read(list)
  const no = (error: string): Changed<S> => ({ ok: false, error })
  if ('add' in change) {
    const why = outcomeRefused(change.add)
    if (why) return no(why)
    if (here.length >= LIMITS.PLAN_DONE) return no(`A step has at most ${LIMITS.PLAN_DONE} outcomes.`)
    const text = change.add.trim()
    return { ok: true, step: withList(step, [...list, { id: idFor(text, taken(list)), text, done: false }]), said: 'Added.' }
  }
  const id = 'edit' in change ? change.edit : 'tick' in change ? change.tick : 'move' in change ? change.move : change.remove
  const place = here.findIndex(({ one }) => one.id === id)
  if (place < 0) return no('That outcome is no longer in this step’s list.')
  const { at, one } = here[place]!
  const put = (next: Record<string, unknown>) => withList(step, list.map((entry, i) => (i === at ? { ...objectOf(entry), ...next } : entry)))
  if ('edit' in change) {
    const why = outcomeRefused(change.text)
    if (why) return no(why)
    return { ok: true, step: put({ text: change.text.trim() }), said: 'Kept.' }
  }
  /* A tick says itself on the page: a sentence under it would be read as the step's state. */
  if ('tick' in change) return { ok: true, step: put({ done: change.done }), said: '' }
  if ('remove' in change) return { ok: true, step: withList(step, list.filter((_, i) => i !== at)), said: `Removed “${one.text}”.` }
  const other = here[place + change.by]
  if (!other) return no('It is already there.')
  return { ok: true, step: withList(step, list.map((entry, i) => (i === at ? list[other.at] : i === other.at ? list[at] : entry))), said: '' }
}

/**
 * A change out of a page's request, or null when it is none: exactly one of the five, so a body that
 * asks for two is none.
 */
export function changeIn(value: unknown): OutcomeChange | null {
  const bag = objectOf(value)
  if (!bag) return null
  const said = (['add', 'edit', 'tick', 'move', 'remove'] as const).filter((key) => Object.hasOwn(bag, key))
  if (said.length !== 1 || typeof bag[said[0]!] !== 'string') return null
  const name = bag[said[0]!] as string
  switch (said[0]!) {
    case 'add':
      return { add: name }
    case 'edit':
      return typeof bag.text === 'string' ? { edit: name, text: bag.text } : null
    case 'tick':
      return typeof bag.done === 'boolean' ? { tick: name, done: bag.done } : null
    case 'move':
      return bag.by === 1 || bag.by === -1 ? { move: name, by: bag.by } : null
    case 'remove':
      return { remove: name }
  }
}

/**
 * A step with its whole list replaced, as an agent's `set_step` and `patch_step` give it: each
 * `{ text, id?, done? }`, or the text alone. An outcome is the one it was by its `id`, or by the very
 * same text, and keeps its tick unless `done` says otherwise; anything else is new, and not ticked. One
 * that does not fit refuses the whole list, so nothing is half written.
 */
export function replaceOutcomes<S extends object>(step: S, given: unknown): { ok: false; error: string } | { ok: true; step: S } {
  if (!Array.isArray(given)) return { ok: false, error: `\`doneWhen\` is a list of { text, id?, done? }, and arrived as ${given === null ? 'null' : typeof given}.` }
  if (given.length > LIMITS.PLAN_DONE) return { ok: false, error: `A step has at most ${LIMITS.PLAN_DONE} outcomes, and \`doneWhen\` has ${given.length}.` }
  const list = listOf(step)
  const had = read(list)
  const out: Record<string, unknown>[] = []
  for (const [i, entry] of given.entries()) {
    const bag = typeof entry === 'string' ? { text: entry } : objectOf(entry)
    const no = (why: string) => ({ ok: false as const, error: `\`doneWhen\` ${i + 1}: ${why}` })
    if (!bag) return no('it is { text, id?, done? }.')
    const why = outcomeRefused(bag.text)
    if (why) return no(why)
    if (bag.done !== undefined && typeof bag.done !== 'boolean') return no('`done` is true or false.')
    if (bag.id !== undefined && (typeof bag.id !== 'string' || !PLAN_ID.test(bag.id))) return no('an `id` is lowercase letters, digits and dashes; leave it out for a new one.')
    const text = (bag.text as string).trim()
    const used = out.map((one) => one.id as string)
    if (typeof bag.id === 'string' && used.includes(bag.id)) return no(`the id ${bag.id} is there twice.`)
    const was = typeof bag.id === 'string' ? had.find(({ one }) => one.id === bag.id) : had.find(({ one }) => one.text === text && !used.includes(one.id))
    /* An id said further down is that entry's, so a new one is not given it. */
    const said = given.flatMap((other) => (typeof objectOf(other)?.id === 'string' ? [objectOf(other)!.id as string] : []))
    const id = typeof bag.id === 'string' ? bag.id : was && !said.includes(was.one.id) ? was.one.id : idFor(text, [...used, ...said, ...taken(list)])
    const kept = was && was.one.id === id ? was : null
    out.push({ ...(kept ? objectOf(list[kept.at]) : {}), id, text, done: typeof bag.done === 'boolean' ? bag.done : (kept?.one.done ?? false) })
  }
  return { ok: true, step: withList(step, out) }
}
