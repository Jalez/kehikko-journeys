import { flatten, type SubtreeNode } from 'kehikot-module-protocol'

import { stepPart } from './src/part.ts'

/**
 * An epic's journey from the flat file, split along the tree of spaces for the move into it (`moveIntoTree`).
 *
 * In the flat layout an epic kept ONE journey: its parts' steps, and every step `under` them, in one list. On the tree
 * every space keeps its own, and a space's journey has one step per sub-space. So the move splits, by one rule at
 * every depth:
 *
 *  - A step whose part names a space under the epic is THAT space's step: it goes to the journey of the space it is
 *    in (its parent in the tree), at any depth. Where the tree and the step's `under` disagree, the tree wins.
 *  - Any other step goes to the journey of the nearest space its `under` chain reaches — a step `under` a sub-space's
 *    step is that sub-space's work — and, reaching none, stays in the epic's journey.
 *  - Every journey the move writes (the epic's, and each space's that a step went to) has one step per sub-space, in
 *    the tree's order (which `follows` sets: a space that follows a sibling is put right after it): the steps that
 *    were there keep what they say, and a sub-space with no step gets one, named after it.
 *  - In each journey an `under` or `after` that names a step now in another journey is dropped: it is said there, by
 *    the spaces' own order. Every other field of a step is kept as written.
 *
 * The epic's own journey keeps every field of its record; a sub-space's new journey is titled by the space and takes
 * the record's `repo` (so a bare ref still names its repository) and the gates its steps name. A journey whose steps
 * are projected from somewhere else (`stepsFrom`) is not split: its steps are not here to split. Pure.
 */

/** One space's journey out of an epic's: the space, and its record as it will be written. */
export interface Piece {
  node: SubtreeNode
  record: Record<string, unknown>
}

type Raw = Record<string, unknown>

const keyOf = (ids: readonly string[]): string => ids.join('/')

function localSteps(mine: Raw[]) {
  const ids = new Set(mine.map(stepPart).filter((one): one is string => one !== null))
  return mine.map((step) => {
    const out = { ...step }
    if (typeof out.under === 'string' && !ids.has(out.under)) delete out.under
    if (Array.isArray(out.after)) {
      const after = out.after.filter((id) => typeof id === 'string' && ids.has(id))
      if (after.length) out.after = after
      else delete out.after
    }
    return out
  })
}

function groupBySpace(steps: Raw[], epic: SubtreeNode) {
  /* The spaces under the epic, every depth, the shallowest first for an id more than one of them has. */
  const all = flatten(epic)
  const byKey = new Map(all.map(({ node }) => [keyOf(node.ids), node]))
  const spaceById = new Map<string, SubtreeNode>()
  for (const { node } of all.slice(1).sort((a, b) => a.node.depth - b.node.depth)) if (!spaceById.has(node.id)) spaceById.set(node.id, node)
  const stepById = new Map<string, Raw>()
  for (const step of steps) {
    const part = stepPart(step)
    if (part !== null && !stepById.has(part)) stepById.set(part, step)
  }
  const spaceOfStep = (step: Raw): SubtreeNode | null => {
    const part = stepPart(step)
    return part === null ? null : (spaceById.get(part) ?? null)
  }

  /* Which space's journey each step goes to. */
  const homeOf = (step: Raw): SubtreeNode => {
    const own = spaceOfStep(step)
    if (own) return byKey.get(keyOf(own.ids.slice(0, -1))) ?? epic
    const seen = new Set<string>()
    for (let up = step.under; typeof up === 'string' && !seen.has(up); ) {
      seen.add(up)
      const space = spaceById.get(up)
      if (space) return space
      up = stepById.get(up)?.under
    }
    return epic
  }
  const groups = new Map<string, Raw[]>()
  for (const step of steps) {
    const home = keyOf(homeOf(step).ids)
    groups.set(home, [...(groups.get(home) ?? []), { ...step }])
  }

  /* One step per sub-space in every journey the move writes, in the tree's order, where the first of them stood
     (else after the rest). A space nothing went to gets no journey: nobody planned anything there yet. */
  for (const { node } of all) {
    const had = groups.get(keyOf(node.ids)) ?? []
    if (!node.children.length || (node !== epic && !had.length)) continue
    const childStep = new Map<string, Raw>()
    for (const step of had) {
      const space = spaceOfStep(step)
      if (space && node.children.includes(space) && !childStep.has(space.id)) childStep.set(space.id, step)
    }
    const theirs = new Set(childStep.values())
    const chain = node.children.map((child) => childStep.get(child.id) ?? { title: child.name, body: '', refs: [], notes: [], part: child.id })
    const first = had.findIndex((step) => theirs.has(step))
    const rest = had.filter((step) => !theirs.has(step))
    const at = first === -1 ? rest.length : had.slice(0, first).filter((step) => !theirs.has(step)).length
    groups.set(keyOf(node.ids), [...rest.slice(0, at), ...chain, ...rest.slice(at)])
  }
  return { all, groups }
}

export function splitByTree(record: Raw, epic: SubtreeNode): Piece[] {
  const steps = (Array.isArray(record.steps) ? record.steps : []).filter((one): one is Raw => !!one && typeof one === 'object' && !Array.isArray(one))
  if (record.stepsFrom !== undefined && record.stepsFrom !== null) return [{ node: epic, record }]

  const { all, groups } = groupBySpace(steps, epic)
  const gates = Array.isArray(record.gates) ? record.gates.filter((one): one is Raw => !!one && typeof one === 'object') : []
  const pieces: Piece[] = []
  for (const { node } of all) {
    const key = keyOf(node.ids)
    const mine = groups.get(key) ?? []
    if (node !== epic && !mine.length) continue
    const kept = localSteps(mine)
    if (node === epic) {
      pieces.push({ node, record: { ...record, steps: kept } })
      continue
    }
    const named = new Set(kept.flatMap((step) => (Array.isArray(step.blockedBy) ? step.blockedBy.filter((id): id is string => typeof id === 'string') : [])))
    const theirGates = gates.filter((gate) => typeof gate.id === 'string' && named.has(gate.id))
    pieces.push({
      node,
      record: {
        slug: node.id,
        title: node.name || node.id,
        ...(typeof record.repo === 'string' ? { repo: record.repo } : {}),
        ...(theirGates.length ? { gates: theirGates } : {}),
        steps: kept,
      },
    })
  }
  return pieces
}
