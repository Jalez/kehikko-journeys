import { LIMITS, PART_ID, spaceOfKey, summaryWords } from 'kehikot-module-protocol'

/**
 * The part a step says it is in, or null: anything that is not a part id is no
 * assignment. This module's own reading of its own record. It used to be the
 * protocol's `stepPart`, which went with the rest of `journey.ts` when the
 * protocol stopped describing this module's file (2.21.0); the rule is the
 * same, so a step is in the same part as before.
 */
export function stepPart(step: unknown): string | null {
  if (!step || typeof step !== 'object') return null
  const part = (step as { part?: unknown }).part
  return typeof part === 'string' && PART_ID.test(part) ? part : null
}

/**
 * The id each step has in the published plan, in order: its part's id, else `step-<n>`, told apart the way
 * `planOfJourney` tells them apart. What a host's `agent.tasks.start { step }`, its record of a step and a
 * caller-step tool name a step by.
 */
export function planStepIds(steps: readonly object[]): string[] {
  const taken = new Set<string>()
  return steps.map((step, i) => {
    const wanted = stepPart(step) ?? `step-${i + 1}`
    let id = wanted
    for (let n = 2; taken.has(id); n += 1) id = `${wanted.slice(0, 76)}-${n}`
    taken.add(id)
    return id
  })
}

/**
 * Where Start starts a step (protocol 2.138.0's `agent.tasks.start { space }`): a step is a child space, so a step in
 * a part is started in that part's space, its journey's space and then the part, at every depth (`[]` is Root's
 * journey). A step in no part is no space yet, so there is nowhere to start it: null, and the caller says so.
 */
export function startSpaceOfStep(key: string, step: unknown): string[] | null {
  const part = stepPart(step)
  return part === null ? null : [...spaceOfKey(key), part]
}

/** What Start says when the step is in no part: the same words at every depth. */
export const NOT_A_SPACE_YET = 'This step is not a space yet, so there is nowhere to start it: give it a part of its own (a sub-space), then Start.'

/**
 * What the page asks Kehikot for when a step stands alone on the tree of spaces (`spaces.create` at Root): a space named
 * as the step is, one line no longer than a host takes, and summed up by the same words, cut to what a summary holds
 * (`LIMITS.SPACE_SUMMARY_WORDS`). A host declines a create without a summary (protocol 2.159.0).
 */
export function standAloneSpace(title: string): { space: string[]; name: string; summary: string } {
  const name = title.replace(/\s+/g, ' ').trim().slice(0, LIMITS.TITLE)
  return { space: [], name, summary: summaryWords(name).slice(0, LIMITS.SPACE_SUMMARY_WORDS).join(' ').slice(0, LIMITS.SPACE_SUMMARY) }
}
