import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { mailbox } from 'kehikot-module-protocol/client'

import { App } from '../src/app.tsx'

import { scrolls, settle, started, store, stubHost, type Wire } from './host.ts'

/** A step's life on the page: its "more", close with a line and reopen, set aside and resume, move out and Take back, drop, make an epic. */

const STEPS = [
  { title: 'One', body: 'Do it', refs: ['gh#1'], notes: [], part: 'one' },
  { title: 'Two', body: '', refs: ['gh#3'], notes: [], part: 'two' },
]

let wire: Wire
let projects = 0
const posted: { path: string; body: Record<string, unknown> }[] = []

beforeAll(async () => {
  wire = await started()
})
beforeEach(() => {
  store.reset()
  posted.length = 0
  store.journey = { ...store.journey, steps: STEPS } as unknown as typeof store.journey
  store.others = [{ slug: 'lane', title: 'Lane' }]
})
afterEach(async () => {
  await settle()
  cleanup()
  document.body.innerHTML = ''
  mailbox.forget?.()
})
afterAll(() => store.reset())

/** The store's answer to a life press: the journey changed by `change`, said as `said`, with `extra` beside it. */
function answering(change: (path: string, body: Record<string, unknown>) => { steps?: unknown[]; journey?: Record<string, unknown>; said?: string; extra?: Record<string, unknown> } | { error: string }) {
  store.life = (path, body) => {
    posted.push({ path, body })
    const out = change(path, body)
    if ('error' in out) return { ok: false, error: out.error }
    store.journey = { ...store.journey, ...(out.steps ? { steps: out.steps } : {}), ...(out.journey ?? {}) } as unknown as typeof store.journey
    return { ok: true, journey: { ...store.journey, listed: null }, said: out.said ?? 'kept', ...(out.extra ?? {}) }
  }
}

async function framed() {
  const host = stubHost({ answers: ['selection.set', 'content.changed', 'tracker.get'] })
  render(<App />)
  projects += 1
  host.greet([], { projectPath: `/Users/somebody/Projects/life-${projects}` })
  await settle()
  await settle()
  return host
}

const stepOf = (n: number) => document.querySelector(`[data-step="${n}"]`) as HTMLElement
const more = (n: number) => document.querySelector(`[data-more="${n}"]`) as HTMLButtonElement
const button = (within: Element, text: string) => [...within.querySelectorAll('button')].find((one) => one.textContent === text) as HTMLButtonElement | undefined
const press = async (one: Element | undefined | null) => {
  if (!one) throw new Error('nothing to press')
  fireEvent.click(one)
  await settle()
  await settle()
}

describe('a step’s more', () => {
  test('is folded until asked for, and offers close, set aside, move and drop', async () => {
    await framed()
    expect(document.querySelector('[data-life-menu]')).toBeNull()
    expect(more(1).getAttribute('aria-expanded')).toBe('false')
    await press(more(1))
    const menu = stepOf(1).querySelector('[data-life-menu]')!
    expect([...menu.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['Close…', 'Set aside', 'Move…', 'Drop…'])
    await press(more(1))
    expect(document.querySelector('[data-life-menu]')).toBeNull()
  })
})

describe('close with a line, and reopen', () => {
  test('the line is sent, the step says it is closed in those words, and Reopen brings it back; the view does not move', async () => {
    await framed()
    scrolls.reset()
    answering((path, body) => {
      if (path === '/api/step/close') return { steps: [{ ...STEPS[0], marked: { at: '2026-12-04T10:00:00.000Z', says: body.says } }, STEPS[1]], said: 'Closed step 1 (“One”): “merged in !81”. Its conversation was told.' }
      return { steps: STEPS, said: 'Reopened step 1 (“One”). Its conversation was told.' }
    })
    await press(more(1))
    await press(button(stepOf(1), 'Close…'))
    const form = stepOf(1).querySelector('[data-life-form="close"]') as HTMLFormElement
    const submit = button(form, 'Close')!
    expect(submit.disabled).toBe(true)
    fireEvent.change(form.querySelector('input')!, { target: { value: 'merged in !81' } })
    fireEvent.submit(form)
    await settle()
    await settle()
    expect(posted).toEqual([{ path: '/api/step/close', body: expect.objectContaining({ slug: 'probe', step: 'one', says: 'merged in !81' }) as never }])
    expect(stepOf(1).querySelector('[data-life-badge="closed"]')).not.toBeNull()
    expect(stepOf(1).querySelector('[data-life="closed"]')!.textContent).toContain('Closed: merged in !81')
    expect(document.querySelector('[data-life-menu], [data-life-form]')).toBeNull()
    expect(wire.getSnapshot().said).toContain('Its conversation was told.')
    await press(button(stepOf(1), 'Reopen'))
    expect(posted[1]).toEqual({ path: '/api/step/reopen', body: expect.objectContaining({ step: 'one' }) as never })
    expect(stepOf(1).querySelector('[data-life]')).toBeNull()
    expect(scrolls.count()).toBe(0)
  })

  test('a refusal is said, and the line stays typed', async () => {
    await framed()
    answering(() => ({ error: 'A line is at most 200 characters.' }))
    await press(more(2))
    await press(button(stepOf(2), 'Close…'))
    const form = stepOf(2).querySelector('[data-life-form="close"]') as HTMLFormElement
    fireEvent.change(form.querySelector('input')!, { target: { value: 'too long' } })
    fireEvent.submit(form)
    await settle()
    await settle()
    expect(wire.getSnapshot().said).toBe('A line is at most 200 characters.')
    expect((stepOf(2).querySelector('[data-life-form="close"] input') as HTMLInputElement).value).toBe('too long')
  })
})

describe('set aside, and resume', () => {
  test('one press each, said in words beside the title and under it', async () => {
    await framed()
    answering((path, body) =>
      path === '/api/step/aside' && body.aside === true
        ? { steps: [STEPS[0], { ...STEPS[1], aside: { at: '2026-12-04T10:00:00.000Z' } }], said: 'Set step 2 (“Two”) aside.' }
        : { steps: STEPS, said: 'Resumed step 2 (“Two”).' },
    )
    await press(more(2))
    await press(button(stepOf(2), 'Set aside'))
    expect(posted[0]).toEqual({ path: '/api/step/aside', body: expect.objectContaining({ step: 'two', aside: true }) as never })
    expect(stepOf(2).querySelector('[data-life-badge="set aside"]')).not.toBeNull()
    expect(stepOf(2).querySelector('[data-life="aside"]')!.textContent).toContain('nobody’s turn, for now')
    await press(button(stepOf(2), 'Resume'))
    expect(posted[1]).toEqual({ path: '/api/step/aside', body: expect.objectContaining({ step: 'two', aside: false }) as never })
    expect(stepOf(2).querySelector('[data-life]')).toBeNull()
  })
})

describe('move out, and Take back', () => {
  test('to another journey or to stand alone; the move is offered once with Take back, which puts it back', async () => {
    await framed()
    const change = { id: 'c1', kind: 'moved', by: 'person', at: '2026-12-04T10:00:00.000Z', said: 'You moved “Two” from probe to lane.', seen: true }
    answering((path) =>
      path === '/api/step/move-out'
        ? { steps: [STEPS[0]], said: 'Moved step 2 (“Two”) out of probe to the end of lane.', extra: { change } }
        : { steps: STEPS, said: 'Took back: “Two” is in probe again.' },
    )
    await press(more(2))
    await press(button(stepOf(2), 'Move…'))
    const form = stepOf(2).querySelector('[data-life-form="move"]') as HTMLFormElement
    const select = form.querySelector('select')!
    expect([...select.options].map((one) => one.textContent)).toEqual(['Move to…', 'Lane', 'Stand alone, in no epic'])
    fireEvent.change(select, { target: { value: 'lane' } })
    fireEvent.submit(form)
    await settle()
    await settle()
    expect(posted[0]).toEqual({ path: '/api/step/move-out', body: expect.objectContaining({ step: 'two', to: 'lane' }) as never })
    expect(document.querySelector('[data-step="2"]')).toBeNull()
    const row = document.querySelector('[data-change="c1"]')!
    expect(row.textContent).toContain('You moved “Two” from probe to lane.')
    await press(button(row, 'Take back'))
    expect(posted[1]).toEqual({ path: '/api/change/take-back', body: expect.objectContaining({ change: 'c1', slug: 'probe' }) as never })
    expect(document.querySelector('[data-changes]')).toBeNull()
    expect(stepOf(2)).not.toBeNull()
  })

  test('to stand alone sends alone, not a journey', async () => {
    await framed()
    answering(() => ({ steps: [STEPS[1]], said: 'Moved.' }))
    await press(more(1))
    await press(button(stepOf(1), 'Move…'))
    const form = stepOf(1).querySelector('[data-life-form="move"]') as HTMLFormElement
    const select = form.querySelector('select')!
    fireEvent.change(select, { target: { value: select.options[2]!.value } })
    fireEvent.submit(form)
    await settle()
    await settle()
    expect(posted[0]!.body).toMatchObject({ step: 'one', alone: true })
    expect(posted[0]!.body.to).toBeUndefined()
  })

  test('an agent’s change stays offered until it is put away, which takes it off at once', async () => {
    store.journey = { ...store.journey, steps: STEPS, changes: [{ id: 'a1', kind: 'moved', by: 'agent', at: '2026-12-04T10:00:00.000Z', said: 'An agent moved “Three” from probe to lane.', seen: false }] } as unknown as typeof store.journey
    await framed()
    answering(() => ({}))
    const row = document.querySelector('[data-change="a1"]')!
    expect(row.textContent).toContain('An agent moved “Three”')
    await press(row.querySelector('[aria-label^="Put away"]'))
    expect(posted).toEqual([{ path: '/api/change/put-away', body: expect.objectContaining({ change: 'a1' }) as never }])
    expect(document.querySelector('[data-changes]')).toBeNull()
  })
})

describe('drop with a line', () => {
  test('the line is sent and the step goes', async () => {
    await framed()
    answering(() => ({ steps: [STEPS[0]], said: 'Dropped step 2 (“Two”): “not wanted”. Its conversation was told.' }))
    await press(more(2))
    await press(button(stepOf(2), 'Drop…'))
    const form = stepOf(2).querySelector('[data-life-form="drop"]') as HTMLFormElement
    expect(form.textContent).toContain('its conversation is stopped and told why')
    fireEvent.change(form.querySelector('input')!, { target: { value: 'not wanted' } })
    fireEvent.submit(form)
    await settle()
    await settle()
    expect(posted[0]).toEqual({ path: '/api/step/drop', body: expect.objectContaining({ step: 'two', says: 'not wanted' }) as never })
    expect(document.querySelector('[data-step="2"]')).toBeNull()
  })
})

describe('a step standing alone', () => {
  test('says so, and is made an epic with one press; an epic does not say it', async () => {
    store.journey = { ...store.journey, steps: [STEPS[0]], alone: true } as unknown as typeof store.journey
    await framed()
    answering(() => ({ journey: { alone: undefined }, said: 'Made “A journey” an epic (probe).', extra: { change: { id: 'e1', kind: 'epic', by: 'person', at: '2026-12-04T10:00:00.000Z', said: 'You made “A journey” an epic.', seen: true } } }))
    const line = document.querySelector('[data-alone]')!
    expect(line.textContent).toContain('A step standing alone, in no epic.')
    await press(button(line, 'Make an epic of it'))
    expect(posted).toEqual([{ path: '/api/journey/epic', body: expect.objectContaining({ slug: 'probe' }) as never }])
    expect(posted[0]!.body.step).toBeUndefined()
    expect(document.querySelector('[data-alone]')).toBeNull()
    expect(document.querySelector('[data-change="e1"]')!.textContent).toContain('You made “A journey” an epic.')
  })
})

describe('a step’s conversation says it is done', () => {
  const ASK = { id: 'k1', at: '2026-12-04T10:00:00.000Z', slug: 'probe', step: 'two', part: 'two', title: 'Two', line: 'merged in !5' }

  test('one Inbox item, Close and Not yet on the step; Close sends the ask and both go at once', async () => {
    store.journey = { ...store.journey, steps: STEPS, asks: [ASK] } as unknown as typeof store.journey
    const host = stubHost({ answers: ['selection.set', 'content.changed', 'tracker.get', 'activity.set'] })
    render(<App />)
    projects += 1
    host.greet([], { projectPath: `/Users/somebody/Projects/life-${projects}` })
    await settle()
    await settle()
    const reported = () => host.asked('activity.set').map((one) => (one.params as { items: { id: string; place?: unknown }[] }).items)
    expect(reported().at(-1)).toEqual([expect.objectContaining({ id: 'done-ask:k1', state: 'attention', place: { epic: 'probe', parts: ['two'] } }) as never])
    const line = stepOf(2).querySelector('[data-ask="k1"]')!
    expect(line.textContent).toContain('Its conversation says it is done: merged in !5')
    expect(stepOf(1).querySelector('[data-ask]')).toBeNull()
    answering(() => ({ steps: [STEPS[0], { ...STEPS[1], marked: { at: '2026-12-04T10:01:00.000Z', says: 'merged in !5' } }], journey: { asks: undefined }, said: 'Closed step 2 (“Two”): “merged in !5”.' }))
    await press(button(line, 'Close'))
    expect(posted).toEqual([{ path: '/api/ask/close', body: expect.objectContaining({ ask: 'k1' }) as never }])
    expect(document.querySelector('[data-ask]')).toBeNull()
    expect(reported().at(-1)).toEqual([])
    expect(stepOf(2).querySelector('[data-life="closed"]')!.textContent).toContain('merged in !5')
  })

  test('Not yet sends the ask, and the step stays open', async () => {
    store.journey = { ...store.journey, steps: STEPS, asks: [ASK] } as unknown as typeof store.journey
    await framed()
    answering(() => ({ journey: { asks: undefined }, said: '“Two” stays open: not yet.' }))
    await press(button(stepOf(2).querySelector('[data-ask]')!, 'Not yet'))
    expect(posted).toEqual([{ path: '/api/ask/not-yet', body: expect.objectContaining({ ask: 'k1' }) as never }])
    expect(document.querySelector('[data-ask]')).toBeNull()
    expect(stepOf(2).querySelector('[data-life]')).toBeNull()
  })
})

describe('drop stops its conversation', () => {
  test('the stop is asked in the press, for the step, and what came of it is said', async () => {
    const host = stubHost({ answers: ['selection.set', 'content.changed', 'tracker.get', 'services.call'] })
    render(<App />)
    projects += 1
    host.greet([], { projectPath: `/Users/somebody/Projects/life-${projects}` })
    await settle()
    await settle()
    answering(() => ({ steps: [STEPS[0]], said: 'Dropped step 2 (“Two”): “not wanted”. Its conversation was told.' }))
    await press(more(2))
    await press(button(stepOf(2), 'Drop…'))
    const form = stepOf(2).querySelector('[data-life-form="drop"]') as HTMLFormElement
    fireEvent.change(form.querySelector('input')!, { target: { value: 'not wanted' } })
    fireEvent.submit(form)
    expect(host.asked('services.call').map((one) => one.params)).toEqual([{ service: 'agent.tasks', op: 'stop', body: { forStep: { epic: 'probe', id: 'two' } } }])
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
    await settle()
    await settle()
    expect(posted[0]!.path).toBe('/api/step/drop')
    expect(wire.getSnapshot().said).toContain('Kehikot asks you whether to stop its conversation.')
  })

  test('a host that relays no stop: the conversation is told, as before', async () => {
    const host = stubHost({ answers: ['selection.set', 'content.changed', 'tracker.get', 'services.call'] })
    render(<App />)
    projects += 1
    host.greet([], { projectPath: `/Users/somebody/Projects/life-${projects}` })
    await settle()
    await settle()
    answering(() => ({ steps: [STEPS[0]], said: 'Dropped step 2 (“Two”): “not wanted”. Its conversation was told.' }))
    await press(more(2))
    await press(button(stepOf(2), 'Drop…'))
    const form = stepOf(2).querySelector('[data-life-form="drop"]') as HTMLFormElement
    fireEvent.change(form.querySelector('input')!, { target: { value: 'not wanted' } })
    fireEvent.submit(form)
    host.answer('services.call', { outcome: 'declined', why: 'Kehikot does not relay agent.tasks.stop for a module.', answer: null })
    await settle()
    await settle()
    expect(wire.getSnapshot().said).toBe('Dropped step 2 (“Two”): “not wanted”. Its conversation was told.')
  })
})
