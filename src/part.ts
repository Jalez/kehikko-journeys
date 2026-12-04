import { PART_ID } from 'kehikot-module-protocol'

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
