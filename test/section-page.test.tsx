import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MESSAGE, sectionView, sectionsFor, sectionsSchema } from 'kehikot-module-protocol'
import { mailbox } from 'kehikot-module-protocol/client'
import { HIDE_GROUP } from 'kehikot-module-protocol/facets'

import { MANIFEST } from '../manifest.ts'
import { SECTIONS, conversationOf, sectionOf, turnSaid } from '../src/section.ts'
import { SectionPage } from '../src/view/section.tsx'

import { scrolls, settle, started, store, stubHost, type Wire } from './host.ts'

/** A step's own page in a host: the sections Journeys contributes, each this page drawing one part of one step. */

const STEPS = [
  { title: 'One', body: 'Do it', refs: ['gh#1', 'gh#9'], roles: { 'gh#9': 'related' }, notes: [], part: 'one', doneWhen: [{ id: 'tests', text: 'The tests pass', done: false }] },
  { title: 'Two', body: '', refs: [], notes: [], part: 'two' },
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
})
afterEach(async () => {
  await settle()
  cleanup()
  document.body.innerHTML = ''
  mailbox.forget?.()
})
afterAll(() => {
  wire.showSection(null)
  store.reset()
})

function answering(change: (path: string, body: Record<string, unknown>) => { steps: unknown[]; said: string }) {
  store.life = (path, body) => {
    posted.push({ path, body })
    const out = change(path, body)
    store.journey = { ...store.journey, steps: out.steps } as unknown as typeof store.journey
    return { ok: true, journey: { ...store.journey, listed: null }, said: out.said }
  }
}

const RUN = { agent: { module: 'kehikot.some-agent', name: 'Some agent' }, session: 'abc-123', state: 'waits', at: '2026-12-04T10:00:00.000Z' }

/** Framed at one section's view for a step, by a host that answers what is listed; `status` is what it says of whose turn. */
async function shown(id: (typeof SECTIONS)[number]['id'], step = 'one', how: { status?: Record<string, unknown> | null; answers?: string[]; more?: Record<string, unknown>; footed?: boolean; others?: Record<string, unknown>[] } = {}) {
  wire.showSection({ id, epic: 'probe', step })
  const host = stubHost({ answers: how.answers ?? ['tracker.get', 'content.changed', 'services.call', 'steps.status', 'view.goto'] })
  render(<SectionPage />)
  projects += 1
  ;(how.footed ? host.greetFooted : host.greet)([], { projectPath: `/Users/somebody/Projects/section-${projects}`, ...(how.more ?? {}) })
  await settle()
  await settle()
  if (how.status !== undefined && host.asked('steps.status').length) {
    host.answer('steps.status', { steps: [...(how.others ?? []), ...(how.status ? [{ module: 'kehikot.journeys', id: step, runs: [], refs: [], why: '', ...how.status }] : [])] })
    await settle()
  }
  return host
}

const button = (name: string) => document.querySelector(`button[aria-label="${name}"]`) as HTMLButtonElement | null
const press = async (one: Element | null) => {
  if (!one) throw new Error('nothing to press')
  fireEvent.click(one)
  await settle()
  await settle()
}

describe('what is contributed', () => {
  test('four sections, every action first, then whose turn, Done when and links, each a view of this page with the step in it', () => {
    expect(sectionsSchema.parse(MANIFEST.sections)).toEqual([...SECTIONS])
    const laid = sectionsFor('step', [{ id: 'kehikot.journeys', sections: MANIFEST.sections }, { id: 'kehikot.other', sections: [{ id: 'checkout', for: 'step', order: 20, title: 'Checkout', view: '/app?s={step}' }] }])
    expect(laid.map((one) => one.title)).toEqual(['Actions', 'Whose turn', 'Done when', 'Checkout', 'Links'])
    const view = sectionView(SECTIONS[0].view, { module: 'kehikot.journeys', epic: 'probe', id: 'one' })
    expect(view).toBe('/app?section=actions&epic=probe&step=one')
    expect(sectionOf(view.slice(view.indexOf('?')))).toEqual({ id: 'actions', epic: 'probe', step: 'one' })
  })

  test('an address that is not one of them is the page as it always was', () => {
    expect(sectionOf('')).toBeNull()
    expect(sectionOf('?section=record&epic=probe&step=one')).toBeNull()
    expect(sectionOf('?section=links&epic=Not%20A%20Slug&step=one')).toBeNull()
    expect(sectionOf('?section=links&epic=probe')).toBeNull()
  })

  test('whose turn has more to say than the pill only while it is the person’s', () => {
    expect(turnSaid(null)).toBeNull()
    for (const turn of ['agent', 'blocked', 'done', 'idle', 'aside'] as const) expect(turnSaid({ turn, why: 'Something.', runs: [] })).toBeNull()
    expect(turnSaid({ turn: 'you', why: 'Its conversation waits for your answer.', runs: [RUN as never] })).toEqual({ why: 'Its conversation waits for your answer.', run: 'Some agent: waiting for you' })
    expect(conversationOf({ runs: [{ ...RUN, session: null } as never, RUN as never] })).toBe('abc-123')
    expect(conversationOf({ runs: [] })).toBeNull()
  })
})

describe('a section reads the step its address names', () => {
  test('the epic of the address, not the one the canvas stands on; and it reports no header, footer, filter or Inbox item, and never scrolls', async () => {
    scrolls.reset()
    store.journey = { ...store.journey, steps: STEPS, asks: [{ id: 'k1', at: '2026-12-04T10:00:00.000Z', slug: 'probe', step: 'one', part: 'one', title: 'One', line: 'only a section would say this' }] } as unknown as typeof store.journey
    store.asked.length = 0
    const host = await shown('links', 'one', { more: { epic: 'elsewhere', filters: { [HIDE_GROUP]: ['issue:closed', 'change:merged'] } }, answers: ['tracker.get', 'content.changed', 'activity.set', 'steps.status'], footed: true })
    expect(store.asked.some((line) => line.includes('/api/journey?') && line.includes('slug=probe'))).toBe(true)
    expect(document.querySelector('[data-section="links"] [data-link="gh#1"]')).not.toBeNull()
    /* What the client replays on the greeting is what this one page module said before a section was shown (only
       in this suite, where the store is started once for every file): it comes before the page's first resize. */
    const since = host.said.findIndex((one) => one.type === MESSAGE.RESIZE)
    expect(since).toBeGreaterThan(-1)
    const kinds = host.said.slice(since).map((one) => one.type)
    for (const kind of [MESSAGE.FILTERS, MESSAGE.HEADER, MESSAGE.FOOTER, MESSAGE.REFRESHABLE]) expect(kinds).not.toContain(kind)
    /* Nothing of this journey's asks goes to the Inbox from a section (what the client replays is another page's). */
    expect(JSON.stringify(host.asked('activity.set').map((one) => one.params))).not.toContain('only a section would say this')
    expect(scrolls.count()).toBe(0)
  })

  test('a pick on the canvas moves nothing in it, and "All epics" does not take it off its step', async () => {
    scrolls.reset()
    const host = await shown('links', 'one', { more: { scope: 'project' } })
    expect(document.querySelector('[data-section-links] [data-link="gh#1"]')).not.toBeNull()
    host.context(['gh#1'], 'probe', { projectPath: `/Users/somebody/Projects/section-${projects}`, scope: 'project' })
    await settle()
    await settle()
    expect(scrolls.count()).toBe(0)
    expect(document.querySelector('[data-section-links] [data-link="gh#1"]')).not.toBeNull()
  })

  test('takes the host’s theme from its greeting', async () => {
    await shown('links', 'one', { more: { theme: 'dark' } })
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  test('a step that is no longer there says so', async () => {
    await shown('links', 'gone')
    expect(document.querySelector('[data-section-gone]')?.textContent).toBe('This step is no longer in probe.')
  })
})

describe('Actions', () => {
  test('Start, Set aside and Close with a line, each under the same name when folded to its icon', async () => {
    await shown('actions', 'one', { status: { turn: 'idle' } })
    const names = [...document.querySelectorAll('[data-section-actions] button')].map((one) => [one.getAttribute('aria-label'), one.querySelector('[data-action-name]')?.textContent, Boolean(one.querySelector('svg'))])
    expect(names).toEqual([
      ['Start', 'Start', true],
      ['Set aside', 'Set aside', true],
      ['Close with a line', 'Close with a line', true],
    ])
  })

  test('Start asks the host for an agent on this step, in the press', async () => {
    const host = await shown('actions', 'one', { status: { turn: 'idle' } })
    await press(button('Start'))
    const asked = host.asked('services.call')
    expect(asked).toHaveLength(1)
    expect(asked[0]!.params).toMatchObject({ service: 'agent.tasks', op: 'start', body: { step: { epic: 'probe', id: 'one' } } })
  })

  test('once the step has a conversation, Open its conversation asks the host to show it, naming no module', async () => {
    const host = await shown('actions', 'one', { status: { turn: 'you', why: 'It waits for you.', runs: [RUN] } })
    expect(button('Start')).toBeNull()
    await press(button('Open its conversation'))
    expect(host.asked('view.goto').at(-1)!.params).toEqual({ epic: 'probe', show: { subject: 'agent-session', id: 'abc-123' } })
  })

  test('a host that cannot start shows no Start, and the rest still stands', async () => {
    await shown('actions', 'one', { answers: ['tracker.get'] })
    expect(button('Start')).toBeNull()
    expect(button('Set aside')).not.toBeNull()
  })

  test('Set aside, then Resume', async () => {
    answering((path, body) => ({
      steps: [{ ...STEPS[0], ...(body.aside ? { aside: { at: '2026-12-04T10:00:00.000Z' } } : {}) }, STEPS[1]],
      said: body.aside ? 'Set step 1 aside.' : 'Resumed step 1.',
    }))
    await shown('actions', 'one', { status: { turn: 'idle' } })
    await press(button('Set aside'))
    expect(posted[0]).toEqual({ path: '/api/step/aside', body: expect.objectContaining({ slug: 'probe', step: 'one', aside: true }) as never })
    expect(button('Set aside')).toBeNull()
    expect(document.querySelector('[data-section-said]')?.textContent).toBe('Set step 1 aside.')
    await press(button('Resume'))
    expect(posted[1]).toEqual({ path: '/api/step/aside', body: expect.objectContaining({ step: 'one', aside: false }) as never })
  })

  test('Close with a line asks for the line, closes, and offers Reopen; nothing takes focus', async () => {
    answering((path, body) => ({
      steps: [path === '/api/step/close' ? { ...STEPS[0], marked: { at: '2026-12-04T10:00:00.000Z', says: body.says } } : STEPS[0], STEPS[1]],
      said: path === '/api/step/close' ? 'Closed step 1.' : 'Reopened step 1.',
    }))
    await shown('actions', 'one', { status: { turn: 'idle' } })
    const before = document.activeElement
    await press(button('Close with a line'))
    const form = document.querySelector('[data-section-close]') as HTMLFormElement
    expect(document.activeElement).toBe(before)
    fireEvent.change(form.querySelector('input')!, { target: { value: 'merged in !81' } })
    fireEvent.submit(form)
    await settle()
    await settle()
    expect(posted[0]).toEqual({ path: '/api/step/close', body: expect.objectContaining({ step: 'one', says: 'merged in !81' }) as never })
    expect(button('Start')).toBeNull()
    expect(button('Set aside')).toBeNull()
    expect(document.querySelector('[data-section-actions]')!.textContent).toContain('Closed: merged in !81')
    await press(button('Reopen'))
    expect(posted[1]!.path).toBe('/api/step/reopen')
  })
})

describe('Whose turn', () => {
  test('says nothing while it is not the person’s: the pill says it', async () => {
    await shown('whose-turn', 'one', {
      status: { turn: 'agent', why: 'A conversation is working on it.', runs: [{ ...RUN, state: 'working' }] },
      /* Another step's, and another module's step of the same id: neither is this one. */
      others: [
        { module: 'kehikot.journeys', id: 'two', turn: 'you', why: 'Step two waits.', runs: [], refs: [] },
        { module: 'kehikot.other', id: 'one', turn: 'you', why: 'Another module’s step.', runs: [], refs: [] },
      ],
    })
    expect(document.querySelector('[data-section-quiet]')).not.toBeNull()
    expect(document.querySelector('[data-section-turn]')).toBeNull()
  })

  test('says why, while it needs the person', async () => {
    await shown('whose-turn', 'one', { status: { turn: 'you', why: 'Its start failed: the program is not installed.', runs: [{ ...RUN, state: 'failed' }] } })
    expect(document.querySelector('[data-section-turn]')!.textContent).toBe('Its start failed: the program is not installed.Some agent: it failed to start')
  })

  test('a host that cannot say whose turn is never asked', async () => {
    const host = await shown('whose-turn', 'one', { answers: ['tracker.get'] })
    expect(host.asked('steps.status')).toHaveLength(0)
    expect(document.querySelector('[data-section-quiet]')).not.toBeNull()
  })
})

describe('Done when', () => {
  test('its outcomes with ticks, and a tick is sent', async () => {
    await shown('done-when')
    const box = document.querySelector('[data-section-done-when] input[type="checkbox"]') as HTMLInputElement
    expect(document.querySelector('[data-section-done-when]')!.textContent).toContain('The tests pass')
    await press(box)
    expect(store.arranged.at(-1)).toEqual({ path: '/api/step/done-when', body: expect.objectContaining({ step: 'one', change: { tick: 'tests', done: true } }) as never })
  })

  test('a step with none says so, with add', async () => {
    await shown('done-when', 'two')
    expect(document.querySelector('[data-section-done-when]')!.textContent).toContain('Nothing says when it is done yet.')
  })
})

describe('Links', () => {
  test('the step’s issues and changes, a related one said so', async () => {
    await shown('links')
    const rows = [...document.querySelectorAll('[data-section-links] [data-link]')]
    expect(rows.map((one) => one.getAttribute('data-link'))).toEqual(['gh#1', 'gh#9'])
    expect(rows[1]!.textContent).toContain('related')
    expect(rows[0]!.textContent).not.toContain('related')
  })

  test('a step with none says so', async () => {
    await shown('links', 'two')
    expect(document.querySelector('[data-section="links"]')!.textContent).toContain('No issue or change is linked yet.')
  })
})
