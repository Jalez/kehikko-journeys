import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { KEHIKOT_DIR, LIMITS, moduleFolder, planOfJourney, planSchema } from 'kehikot-module-protocol'
import { readPlansFor } from 'kehikot-module-protocol/serve'

import { TICKET, answerAt as answer, writeTicketFor } from '../doors.ts'
import { ID } from '../manifest.ts'
import { backfill, publishedPlan, resetBackfilled } from '../plans.ts'
import { changeIn, changeOutcome, outcomesOf, replaceOutcomes } from '../src/doneWhen.ts'
import { nextStep } from '../src/tree.ts'

/** Done when: a step's outcomes, kept in the record, changed one entry at a time, published in `steps.json`, completing nothing. */

const made: string[] = []
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})
beforeEach(() => resetBackfilled())

const two = [{ id: 'a', text: 'A holds', done: false }, { id: 'b', text: 'B holds', done: true }]

describe('read', () => {
  test('leniently: what is no outcome is left out, and only true is ticked', () => {
    const list = [null, 'x', { id: 'A b', text: 'x' }, { id: 'a', text: 'one', done: 'yes' }, { id: 'a', text: 'again', done: true }, { id: 'b', text: 'two\nlines' }, { id: 'c', text: 'x'.repeat(201) }, { id: 'd', text: 'four', done: true }]
    expect(outcomesOf({ doneWhen: list })).toEqual([{ id: 'a', text: 'one', done: false }, { id: 'd', text: 'four', done: true }])
    expect(outcomesOf({ doneWhen: Array.from({ length: 30 }, (_, i) => ({ id: `o${i}`, text: 'x' })) })).toHaveLength(LIMITS.PLAN_DONE)
    for (const none of [undefined, null, {}, { doneWhen: 'x' }, { doneWhen: { id: 'a', text: 'x' } }]) expect(outcomesOf(none)).toEqual([])
  })
})

describe('one change', () => {
  const step = { title: 'S', doneWhen: [{ id: 'a', text: 'A holds', done: false, since: 2 }, { id: 'junk' }, { id: 'b', text: 'B holds', done: true }] }
  const after = (change: Parameters<typeof changeOutcome>[1]) => {
    const out = changeOutcome(step, change)
    if (!out.ok) throw new Error(out.error)
    return (out.step as { doneWhen?: unknown }).doneWhen
  }

  test('touches the entry it names; what it does not know, and an entry it cannot read, stay', () => {
    expect(after({ tick: 'a', done: true })).toEqual([{ id: 'a', text: 'A holds', done: true, since: 2 }, { id: 'junk' }, { id: 'b', text: 'B holds', done: true }])
    expect(after({ edit: 'a', text: '  A is so ' })).toEqual([{ id: 'a', text: 'A is so', done: false, since: 2 }, { id: 'junk' }, { id: 'b', text: 'B holds', done: true }])
    expect(after({ move: 'b', by: -1 })).toEqual([{ id: 'b', text: 'B holds', done: true }, { id: 'junk' }, { id: 'a', text: 'A holds', done: false, since: 2 }])
    expect(after({ remove: 'a' })).toEqual([{ id: 'junk' }, { id: 'b', text: 'B holds', done: true }])
    expect(after({ add: 'A holds' })).toEqual([...step.doneWhen, { id: 'a-holds', text: 'A holds', done: false }])
  })

  test('an id is not used twice, whatever is in the list', () => {
    const out = changeOutcome({ doneWhen: [{ id: 'same', text: 'x' }, { id: 'same-2' }] }, { add: 'Same' })
    expect(out.ok && (out.step as { doneWhen: { id: string }[] }).doneWhen[2]!.id).toBe('same-3')
    const odd = changeOutcome({}, { add: '⧖ …' })
    expect(odd.ok && (odd.step as unknown as { doneWhen: { id: string }[] }).doneWhen[0]!.id).toBe('outcome')
  })

  test('is refused in words, and nothing is clipped', () => {
    for (const change of [{ add: '' }, { add: '  ' }, { add: 'x'.repeat(201) }, { add: 'a\nb' }, { edit: 'a', text: 'x y' }, { edit: 'gone', text: 'x' }, { tick: 'gone', done: true }, { move: 'a', by: -1 as const }, { move: 'b', by: 1 as const }, { remove: 'junk' }]) {
      const out = changeOutcome(step, change)
      expect(out.ok).toBe(false)
      if (!out.ok) expect(out.error).toMatch(/[a-z]{3}.*\.$/)
    }
    expect(changeOutcome({ doneWhen: Array.from({ length: 20 }, (_, i) => ({ id: `o${i}`, text: 'x' })) }, { add: 'one more' }).ok).toBe(false)
  })

  test('one that is too long is told how long it may be, and one of two lines that it is one line', () => {
    const why = (text: string) => {
      const out = changeOutcome(step, { add: text })
      return out.ok ? '' : out.error
    }
    expect(why('x'.repeat(201))).toBe('An outcome is at most 200 characters, and that one is 201.')
    expect(why('a\nb')).toBe('An outcome is one line of text.')
  })

  test('with nothing left the step keeps no list at all', () => {
    const out = changeOutcome({ title: 'S', doneWhen: [{ id: 'a', text: 'x' }] }, { remove: 'a' })
    expect(out.ok && out.step).toEqual({ title: 'S' } as never)
  })

  test('a request is exactly one change, or none', () => {
    expect(changeIn({ tick: 'a', done: true })).toEqual({ tick: 'a', done: true })
    for (const none of [null, [], 'x', {}, { tick: 'a' }, { tick: 'a', done: 'true' }, { move: 'a', by: 5 }, { edit: 'a' }, { add: 1 }, { add: 'x', remove: 'a' }]) expect(changeIn(none)).toBeNull()
  })
})

describe('the whole list, as an agent gives it', () => {
  test('keeps what each was by its id or its very words, and its tick unless it says', () => {
    const out = replaceOutcomes({ doneWhen: [{ ...two[0], since: 2 }, two[1]] }, ['B holds', { id: 'a', text: 'A is so', done: true }, { text: 'New' }])
    expect(out.ok && out.step).toEqual({ doneWhen: [{ id: 'b', text: 'B holds', done: true }, { id: 'a', text: 'A is so', done: true, since: 2 }, { id: 'new', text: 'New', done: false }] } as never)
  })

  test('one that does not fit refuses them all', () => {
    for (const given of ['x', { text: 'x' }, null, [{}], [1], [{ text: 'x', done: 'yes' }], [{ text: 'x', id: 'A b' }], [{ text: 'x', id: 'a' }, { text: 'y', id: 'a' }], [{ text: 'x'.repeat(201) }], Array.from({ length: 21 }, () => 'x')]) {
      expect(replaceOutcomes({ doneWhen: two }, given).ok).toBe(false)
    }
  })

  test('an id said further down is not taken by the same words above it', () => {
    const out = replaceOutcomes({ doneWhen: two }, ['A holds', { id: 'a', text: 'Something else' }])
    if (!out.ok) throw new Error(out.error)
    expect((out.step as { doneWhen: { id: string }[] }).doneWhen.map((one) => one.id)).toEqual(['a-holds', 'a'])
    expect(planSchema.safeParse({ steps: [{ id: 's', title: 'S', ...out.step }] }).success).toBe(true)
  })
})

const road = (first: Record<string, unknown> = {}) => ({
  slug: 'road',
  title: 'Road',
  steps: [
    { title: 'Draft it', body: '', refs: ['gh#2'], notes: [], part: 'draft', ...first },
    { title: 'Wire it', body: '', refs: ['gh#3'], notes: [], part: 'wire' },
  ],
  groups: [
    { id: 'draft', heading: 'Draft it', refs: [] },
    { id: 'wire', heading: 'Wire it', refs: [] },
  ],
})

function project(first: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'journeys-done-'))
  made.push(root)
  const dir = join(root, KEHIKOT_DIR, moduleFolder(ID))
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'journeys.json')
  writeFileSync(file, `${JSON.stringify({ version: 1, journeys: { road: road(first) } }, null, 2)}\n`)
  const tool = (name: string, args: Record<string, unknown>) =>
    (answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { project: root, slug: 'road', ...args } } }, null)!.body as { result: { content: { text: string }[] } }).result.content[0]!.text
  const page = (path: string, body: Record<string, unknown>, ticket = writeTicketFor(root)) => answer('POST', path, new URLSearchParams(), { project: root, ticket, slug: 'road', ...body }, TICKET)!
  const steps = () => (JSON.parse(readFileSync(file, 'utf8')) as { journeys: { road: { steps: Record<string, unknown>[] } } }).journeys.road.steps
  const published = () => readPlansFor(root, 'road')[0]?.plan.steps ?? []
  return { root, dir, file, tool, page, steps, published }
}

describe('from the page', () => {
  test('a change is made, kept and published, and nothing else about the step moves', () => {
    const { page, steps, published } = project()
    const was = steps()[1]
    expect(page('/api/step/done-when', { step: 'draft', change: { add: 'It is written' } }).status).toBe(200)
    expect(page('/api/step/done-when', { step: 'draft', change: { tick: 'it-is-written', done: true } }).status).toBe(200)
    expect(steps()[0]).toEqual({ ...road().steps[0], doneWhen: [{ id: 'it-is-written', text: 'It is written', done: true }] })
    expect(steps()[1]).toEqual(was!)
    expect(published()[0]!.doneWhen).toEqual([{ id: 'it-is-written', text: 'It is written', done: true }])
    expect(published()[1]!.doneWhen).toBeUndefined()
  })

  test('two windows ticking two outcomes are two changes: neither takes the other back', () => {
    const { page, steps } = project({ doneWhen: two })
    page('/api/step/done-when', { step: 'draft', change: { tick: 'a', done: true } })
    page('/api/step/done-when', { step: 'draft', change: { tick: 'b', done: false } })
    expect(steps()[0]!.doneWhen).toEqual([{ id: 'a', text: 'A holds', done: true }, { id: 'b', text: 'B holds', done: false }])
  })

  test('is refused without the page’s ticket, for a step or an outcome that is gone, and for no change', () => {
    const { page, file } = project({ doneWhen: two })
    const before = readFileSync(file, 'utf8')
    expect(page('/api/step/done-when', { step: 'draft', change: { add: 'x' } }, 'forged').status).toBe(403)
    expect(page('/api/step/done-when', { step: 'gone', change: { add: 'x' } }).status).toBe(404)
    expect(page('/api/step/done-when', { position: 9, change: { add: 'x' } }).status).toBe(404)
    expect(page('/api/step/done-when', { step: 'draft', change: { tick: 'gone', done: true } }).status).toBe(400)
    expect(page('/api/step/done-when', { step: 'draft', change: { add: 'x', remove: 'a' } }).status).toBe(400)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})

describe('from an agent', () => {
  test('set_step and patch_step take it whole; left out it stays, [] clears it', () => {
    const { tool, steps, published } = project({ doneWhen: two })
    tool('patch_step', { step: 'draft', title: 'Drafted' })
    expect(steps()[0]!.doneWhen).toEqual(two)
    tool('set_step', { step: 'draft', title: 'Drafted', refs: ['gh#2'] })
    expect(steps()[0]!.doneWhen).toEqual(two)
    expect(tool('patch_step', { step: 'draft', doneWhen: [{ id: 'a', text: 'A holds', done: true }] })).toContain('`doneWhen`')
    expect(steps()[0]!.doneWhen).toEqual([{ id: 'a', text: 'A holds', done: true }])
    expect(published()[0]!.doneWhen).toEqual([{ id: 'a', text: 'A holds', done: true }])
    tool('patch_steps', { steps: [{ step: 'wire', doneWhen: ['Wired'] }] })
    expect(published()[1]!.doneWhen).toEqual([{ id: 'wired', text: 'Wired', done: false }])
    tool('patch_step', { step: 'draft', doneWhen: [] })
    expect(steps()[0]).not.toHaveProperty('doneWhen')
    expect(published()[0]!.doneWhen).toBeUndefined()
    tool('set_step', { title: 'Third', doneWhen: [{ text: 'So' }] })
    expect(steps()[2]!.doneWhen).toEqual([{ id: 'so', text: 'So', done: false }])
  })

  test('one that does not fit writes nothing, and says which', () => {
    const { tool, file } = project({ doneWhen: two })
    const before = readFileSync(file, 'utf8')
    expect(tool('patch_step', { step: 'draft', title: 'New', doneWhen: [{ text: 'fine' }, { text: 'a\nb' }] })).toMatch(/`doneWhen` 2: .*Nothing was written\./)
    expect(tool('set_step', { step: 'draft', title: 'New', doneWhen: 'fine' })).toContain('The step was not written.')
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})

describe('what it does not do', () => {
  test('ticking completes nothing: the next step is the same with every outcome ticked', () => {
    const open = road({ doneWhen: two }).steps
    const all = road({ doneWhen: two.map((one) => ({ ...one, done: true })) }).steps
    const at = (steps: typeof open) => nextStep(steps, () => false).node?.id
    expect(at(all)).toBe('draft')
    expect(at(all)).toBe(at(open))
  })

  test('a journey that keeps none is published as ever: the same plan, the same bytes', () => {
    const plain = road()
    expect(publishedPlan(plain)).toEqual(planOfJourney(plain)!)
    const { root, dir } = project()
    backfill(root, { road: plain })
    const bytes = readFileSync(join(dir, 'steps.json'), 'utf8')
    expect(bytes).not.toContain('doneWhen')
    resetBackfilled()
    answer('GET', '/api/journey', new URLSearchParams({ project: root, slug: 'road' }), null, null)
    expect(readFileSync(join(dir, 'steps.json'), 'utf8')).toBe(bytes)
  })

  test('reading changes no byte of a file that has outcomes, junk among them', () => {
    const { root, file } = project({ doneWhen: [{ id: 'a', text: 'x', done: 'yes', extra: 1 }, 'junk'] })
    const before = readFileSync(file, 'utf8')
    answer('GET', '/api/journey', new URLSearchParams({ project: root, slug: 'road' }), null, null)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  test('a plan with hand-written junk is still published whole, with what can be read', () => {
    const { page, published } = project({ doneWhen: [{ id: 'a', text: 'x', done: 'yes' }, 'junk', { id: 'a', text: 'again' }] })
    page('/api/step/done-when', { step: 'draft', change: { add: 'more' } })
    expect(published().map((one) => one.id)).toEqual(['draft', 'wire'])
    expect(published()[0]!.doneWhen).toEqual([{ id: 'a', text: 'x', done: false }, { id: 'more', text: 'more', done: false }])
  })

  test('two steps of an older record that name one part each publish their own', () => {
    const plan = publishedPlan({ slug: 'r', title: 'R', steps: [{ title: 'A', part: 'p', doneWhen: [two[0]] }, { title: 'B', part: 'p', doneWhen: [two[1]] }, { title: 'C', doneWhen: [{ id: 'c', text: 'C' }] }] })!
    expect(plan.steps.map((one) => [one.id, one.doneWhen?.map((out) => out.id)])).toEqual([['p', ['a']], ['p-2', ['b']], ['step-3', ['c']]])
  })
})
