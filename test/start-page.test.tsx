import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MESSAGE, PROTOCOL, SERVICE_CALL_SAYS, callDeclined, callUnavailable, headerItemsSchema, readServiceCall } from 'kehikot-module-protocol'
import { mailbox } from 'kehikot-module-protocol/client'
import { fakeServiceHost, type FakeServiceHost } from 'kehikot-module-protocol/testing'

import { App } from '../src/app.tsx'
import { askedSaid } from '../src/asked.ts'
import { briefOf } from '../src/brief.ts'
import { headerItems } from '../src/footer.ts'

import { settle, started, store, stubHost, type Wire } from './host.ts'

/** Start on a step, on the page: one press, one ask, in the press; every answer in words; and Done when. */

const ANSWERS = ['services.call', 'selection.set', 'content.changed', 'tracker.get']
const STEPS = [
  { title: 'One', body: 'Do it', refs: ['gh#1'], notes: [], part: 'one' },
  {
    title: 'Two',
    body: '',
    refs: ['gh#3'],
    notes: [],
    part: 'two',
    doneWhen: [
      { id: 'a', text: 'A holds', done: false },
      { id: 'b', text: 'B holds', done: true },
    ],
  },
]
const PART_LIST = [
  { id: 'one', name: 'One' },
  { id: 'two', name: 'Two' },
]

let wire: Wire
let projects = 0
beforeAll(async () => {
  wire = await started()
})
beforeEach(() => {
  store.reset()
  store.journey = { ...store.journey, goal: 'Get there', steps: STEPS } as unknown as typeof store.journey
  store.parts = PART_LIST
})
afterEach(async () => {
  await settle()
  cleanup()
  document.body.innerHTML = ''
  mailbox.forget?.()
})
afterAll(() => store.reset())

type Framed = ReturnType<typeof stubHost>
const here = () => ({ projectPath: `/Users/somebody/Projects/start-${projects}` })
/** Framed by a host, on a project of this case's own (the store is the page's, and lives across cases). */
async function framed(how: { answers?: readonly string[] } = { answers: ANSWERS }, selection: string[] = []): Promise<Framed> {
  const host = stubHost(how)
  render(<App />)
  projects += 1
  host.greetFooted(selection, here())
  await settle()
  await settle()
  return host
}
const calls = (host: Framed) => host.asked('services.call').map((one) => one.params)
const startOf = (position: number) => document.querySelector(`[data-start="${position}"]`) as HTMLButtonElement | null
const saidOn = () => document.querySelector('[data-start-said]')?.textContent ?? null
const briefFor = (index: number) => briefOf({ slug: 'probe', title: 'A journey', goal: 'Get there', steps: STEPS } as never, index)!

describe('only a press asks', () => {
  test('nothing that is not a press on Start asks: a load, contexts, picks, walks, a refresh', async () => {
    const host = await framed()
    expect(startOf(1)).not.toBeNull()
    host.context(['gh#3'], 'probe', here())
    host.post({ type: MESSAGE.REFRESH })
    host.post({ type: MESSAGE.GOTO, id: 'g1', protocol: PROTOCOL, step: 2 })
    await settle()
    startOf(1)!.focus()
    fireEvent.mouseOver(startOf(1)!)
    expect(calls(host)).toEqual([])
  })

  test('the ask is out before the press is over, with the plan’s title and brief and nothing else', async () => {
    const host = await framed()
    fireEvent.click(startOf(2)!)
    /* No await in between: the host reads the press as the request arrives. */
    const built = briefFor(1)
    expect(calls(host)).toEqual([{ service: 'agent.tasks', op: 'start', body: { title: built.title, brief: built.brief, step: { epic: 'probe', id: 'two' } } }])
    expect(readServiceCall(calls(host)[0], { kind: 'page', pressed: true }).ok).toBe(true)
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
  })

  test('with no fresh press the host declines, and the step says so in its words', async () => {
    const host = await framed()
    fireEvent.click(startOf(1)!)
    const read = readServiceCall(calls(host)[0], { kind: 'page', pressed: false })
    if (read.ok) throw new Error('taken without a press')
    host.answer('services.call', read.result)
    await settle()
    expect(saidOn()).toContain(SERVICE_CALL_SAYS.noPress)
    expect(store.askedToStart).toEqual([])
    expect(document.querySelector('[data-asked]')).toBeNull()
  })
})

describe('each answer', () => {
  test('asked: says it was asked and that the choice is not known here, keeps it, and shows no state', async () => {
    const host = await framed()
    fireEvent.click(startOf(2)!)
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
    await settle()
    await settle()
    expect(saidOn()).toContain('Asked to start step 2')
    expect(store.askedToStart).toMatchObject([{ slug: 'probe', step: 'two', came: 'dialog' }])
    const mark = document.querySelector('[data-asked]')!
    expect(mark.textContent).toMatch(/^▷ Asked to start, \d/)
    expect(mark.closest('[data-step]')!.getAttribute('data-step')).toBe('2')
    for (const guessed of ['running', 'working', 'in progress', 'was started']) expect(document.body.textContent).not.toContain(guessed)
    expect(host.asked('content.changed').length).toBeGreaterThan(0)
  })

  test('declined and unavailable: the why, nothing kept, and it can be pressed again', async () => {
    const host = await framed()
    for (const said of [callDeclined('you closed three of its requests.'), callUnavailable('No agent that starts work is on this kehikko.')]) {
      fireEvent.click(startOf(1)!)
      host.answer('services.call', said)
      await settle()
      expect(saidOn()).toContain(said.why)
      expect(saidOn()).toContain('tep 1, “One”')
    }
    expect(calls(host)).toHaveLength(2)
    expect(store.askedToStart).toEqual([])
  })

  test('something of another shape, and a refusal of the host’s, are words too', async () => {
    const host = await framed()
    fireEvent.click(startOf(1)!)
    host.answer('services.call', { outcome: 'started' })
    await settle()
    expect(saidOn()).toMatch(/not started|could not be started/)
    fireEvent.click(startOf(1)!)
    host.refuse('It may not.', 'services.call')
    await settle()
    expect(saidOn()).toContain('It may not.')
    fireEvent.click(startOf(1)!)
    host.refuse('No such method.', 'services.call', 'unknown-method')
    await settle()
    expect(saidOn()).toContain('too old')
    expect(store.askedToStart).toEqual([])
  })

  test('a why of markup is text, and is never a link', async () => {
    const host = await framed()
    fireEvent.click(startOf(1)!)
    host.answer('services.call', callDeclined('<img src=x onerror=alert(1)> see https://x.example #41'))
    await settle()
    const said = document.querySelector('[data-start-said]')!
    expect(said.textContent).toContain('<img src=x')
    expect(said.children).toHaveLength(0)
  })

  test('a long why is whole on the step, where the footer clips it', async () => {
    const host = await framed()
    fireEvent.click(startOf(1)!)
    host.answer('services.call', callDeclined(`${'word '.repeat(70)}end.`))
    await settle()
    expect(saidOn()).toContain('word end.')
  })

  test('an ask that could not be kept says that, and was asked all the same', async () => {
    const host = await framed()
    fireEvent.click(startOf(1)!)
    store.fail = 'the file could not be read.'
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
    await settle()
    await settle()
    expect(saidOn()).toContain('Asked to start step 1')
    expect(saidOn()).toContain('the file could not be read.')
  })

  test('a brief that was cut says so', async () => {
    store.journey = { ...store.journey, steps: [{ ...STEPS[0], body: 'x '.repeat(9000) }, STEPS[1]] } as unknown as typeof store.journey
    const host = await framed()
    fireEvent.click(startOf(1)!)
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
    await settle()
    await settle()
    expect(saidOn()).toContain('cut to fit: the step’s text')
  })
})

describe('twice', () => {
  test('a second press while the first is out asks nothing more, on any step, and says so', async () => {
    const host = await framed()
    fireEvent.click(startOf(1)!)
    expect(startOf(1)!.textContent).toBe('asking…')
    fireEvent.click(startOf(1)!)
    fireEvent.click(startOf(2)!)
    expect(calls(host)).toHaveLength(1)
    expect(saidOn()).toContain('already')
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
    await settle()
    expect(startOf(1)!.textContent).toBe('Start')
  })

  test('two windows: the second is declined while the person is asked about the first, and its words say so', async () => {
    const service: FakeServiceHost = await fakeServiceHost({
      provider: () => ({ origin: 'http://127.0.0.1:1', start: '/api/x' }),
      /* The plan this module publishes: the step a start names is one of its steps. */
      plans: () => ({ probe: { steps: [{ id: 'one', title: 'One' }, { id: 'two', title: 'Two' }] as never } }),
    })
    try {
      const host = await framed()
      /* Another window of this module, with its own press. */
      const { title, brief } = briefFor(1)
      expect((await service.page('kehikot.journeys', { service: 'agent.tasks', op: 'start', body: { title, brief } }, { pressed: true })).outcome).toBe('asked')
      fireEvent.click(startOf(2)!)
      host.answer('services.call', await service.page('kehikot.journeys', calls(host)[0], { pressed: true }))
      await settle()
      expect(saidOn()).toContain('you are being asked about another one')
      expect(service.dialogs).toHaveLength(1)
      /* What the person reads there is exactly what was sent. */
      expect(service.dialogs[0]!.body).toEqual({ title, brief })
      expect(calls(host)[0]).toMatchObject({ body: { step: { epic: 'probe', id: 'two' } } })
      expect(store.askedToStart).toEqual([])
    } finally {
      await service.close()
    }
  })

  test('a start asked for elsewhere shows here with the journey as it is read', async () => {
    store.journey = { ...store.journey, starts: { two: { at: '2026-01-02T10:00:00Z', by: 'agent', came: 'accepted' } } } as unknown as typeof store.journey
    await framed()
    expect(document.querySelector('[data-step="2"] [data-asked]')!.textContent).toContain('An agent asked to start it, ')
    expect(document.querySelector('[data-step="1"] [data-asked]')).toBeNull()
  })
})

describe('where it cannot', () => {
  test('an older host: no Start anywhere, why once, none in the header, and nothing asked', async () => {
    const host = await framed({ answers: ['selection.set'] }, ['gh#3'])
    expect(document.querySelectorAll('[data-start]')).toHaveLength(0)
    expect(document.querySelectorAll('[data-start-why]')).toHaveLength(1)
    expect(document.querySelector('[data-start-why]')!.textContent).toContain('too old')
    const header = host.said.filter((one) => one.type === MESSAGE.HEADER).at(-1) as { items?: { id: string }[] } | undefined
    expect((header?.items ?? []).map((one) => one.id)).not.toContain('start')
    expect(wire.startStep(0)).toContain('too old')
    expect(calls(host)).toEqual([])
  })

  test('a host that says nothing of what it answers is an older one', async () => {
    await framed({})
    expect(document.querySelectorAll('[data-start]')).toHaveLength(0)
    expect(document.querySelectorAll('[data-start-why]')).toHaveLength(1)
  })

  test('a host that can: no sentence about why not', async () => {
    await framed()
    expect(document.querySelectorAll('[data-start]')).toHaveLength(2)
    expect(document.querySelector('[data-start-why]')).toBeNull()
  })

  test('a step that is gone asks nothing', async () => {
    const host = await framed()
    expect(wire.startStep(9)).toContain('no longer here')
    expect(wire.startStep(-1)).toContain('no longer here')
    expect(calls(host)).toEqual([])
  })
})

describe('the header’s Run item', () => {
  type Item = { id: string; label: string; disabled?: string | null }
  const header = (host: Framed) => (host.said.filter((one) => one.type === MESSAGE.HEADER).at(-1) as { items: Item[] }).items.find((one) => one.id === 'start')!
  const press = (host: Framed, id: string) => host.post({ type: MESSAGE.PRESS, protocol: PROTOCOL, id, item: 'start' })

  test('is never pressed by an agent, which is sent to the tool', () => {
    const [item] = headerItemsSchema.parse(headerItems({ named: 0, all: false, start: { position: 2, why: null, busy: false } }))
    expect(item).toMatchObject({ kind: 'run', id: 'start', label: 'Start step 2', agents: false, tool: 'start_step', disabled: null, state: 'idle' })
    expect(headerItems({ named: 0, all: false, start: null })).toEqual([])
    expect(headerItems({ named: 0, all: false, start: { position: null, why: 'No.', busy: true } })[0]).toMatchObject({ label: 'Start the picked step', disabled: 'No.', state: 'busy' })
  })

  test('is the picked step’s, and a press asks for that step', async () => {
    const host = await framed(undefined, ['gh#3'])
    expect(header(host)).toMatchObject({ label: 'Start step 2', disabled: null })
    press(host, 'p1')
    await settle()
    expect((calls(host)[0] as { body: { title: string } }).body.title).toBe('Step 2: Two')
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
  })

  test('with none picked it is there, says why, and a press asks nothing', async () => {
    const host = await framed()
    expect(header(host).disabled).toContain('No step is picked')
    press(host, 'p2')
    await settle()
    expect(calls(host)).toEqual([])
  })

  test('with several picked it says to pick one', async () => {
    const host = await framed(undefined, ['gh#1', 'gh#3'])
    expect(header(host).disabled).toContain('2 steps are picked')
    press(host, 'p3')
    await settle()
    expect(calls(host)).toEqual([])
  })
})

describe('what a step says of having been asked for', () => {
  test('is when, and by whom, and nothing else', () => {
    const now = new Date('2026-11-30T18:00:00')
    const at = new Date('2026-11-30T14:32:00').toISOString()
    expect(askedSaid({ at, by: 'person', came: 'dialog' }, now)).toMatch(/^Asked to start, .*32/)
    expect(askedSaid({ at, by: 'agent', came: 'accepted' }, now)).toMatch(/^An agent asked to start it, /)
    expect(askedSaid({ at: new Date('2025-01-05T14:32:00').toISOString(), by: 'person', came: 'dialog' }, now)).toContain('2025')
  })
})

describe('Done when, on the page', () => {
  const changes = () => store.arranged.filter((one) => one.path === '/api/step/done-when').map((one) => one.body)
  const boxes = () => [...document.querySelectorAll('[data-step="2"] [data-outcome] input')] as HTMLInputElement[]

  test('is a list to tick: a tick is one change, and the step is not done by it', async () => {
    await framed()
    expect(boxes().map((box) => box.checked)).toEqual([false, true])
    fireEvent.click(boxes()[0]!)
    await settle()
    await settle()
    expect(changes()).toMatchObject([{ step: 'two', change: { tick: 'a', done: true } }])
    expect(boxes().map((box) => box.checked)).toEqual([true, true])
    expect([...document.querySelectorAll('[data-step="2"] span, [data-step="2"] div')].some((one) => one.textContent === 'done')).toBe(false)
    expect(wire.footState().progress).toMatchObject({ done: 0, total: 2 })
  })

  test('a step with none shows none, until it is open to add one', async () => {
    await framed()
    expect(document.querySelector('[data-step="1"] [data-done-when]')).toBeNull()
    wire.setEditing(0)
    const box = document.querySelector('[aria-label="Add an outcome to step 1"]') as HTMLInputElement
    fireEvent.change(box, { target: { value: 'It is written' } })
    fireEvent.click(document.querySelector('[data-outcome-add]')!)
    await settle()
    await settle()
    expect(changes()).toMatchObject([{ step: 'one', change: { add: 'It is written' } }])
    expect(box.value).toBe('')
    wire.setEditing(0)
  })

  test('open, it is reworded, moved and taken out, the last on a second press', async () => {
    await framed()
    wire.setEditing(1)
    const input = document.querySelector('[aria-label="Outcome 1 of step 2"]') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'A is so' } })
    fireEvent.blur(input)
    await settle()
    fireEvent.click(document.querySelector('[data-outcome="b"] [data-outcome-move="up"]')!)
    await settle()
    fireEvent.click(document.querySelector('[data-outcome="b"] [data-outcome-remove]')!)
    await settle()
    expect(changes()).toHaveLength(2)
    fireEvent.click(document.querySelector('[data-outcome="b"] [data-outcome-remove="sure"]')!)
    await settle()
    expect(changes().map((one) => one.change)).toEqual([{ edit: 'a', text: 'A is so' }, { move: 'b', by: -1 }, { remove: 'b' }])
    wire.setEditing(1)
  })

  test('what is refused keeps the words typed, and says why', async () => {
    await framed()
    wire.setEditing(1)
    const box = document.querySelector('[aria-label="Add an outcome to step 2"]') as HTMLInputElement
    fireEvent.change(box, { target: { value: 'kept words' } })
    store.fail = 'It was refused.'
    fireEvent.click(document.querySelector('[data-outcome-add]')!)
    await settle()
    expect(box.value).toBe('kept words')
    expect(wire.getSnapshot().said).toBe('It was refused.')
    /* Closed on purpose, the words go with the editor; held until then, for a reload. */
    const target = wire.doneTarget(1)
    expect(wire.held(target)?.text).toContain('kept words')
    wire.setEditing(1)
    expect(wire.held(target)).toBeNull()
  })

  test('an outcome of markup is text', async () => {
    store.journey = { ...store.journey, steps: [STEPS[0], { ...STEPS[1], doneWhen: [{ id: 'a', text: '<b>x</b> gh#1', done: false }] }] } as unknown as typeof store.journey
    await framed()
    const row = document.querySelector('[data-step="2"] [data-outcome="a"] span')!
    expect(row.textContent).toBe('<b>x</b> gh#1')
    expect(row.children).toHaveLength(0)
  })
})
