import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { CALLER_STEP, CALLER_STEP_SAYS, KEHIKOT_DIR, PLACE_PARAM, callerStepAnswerSchema, callerStepOf, closedSaid, moduleFolder, type DoorPlace, type MessagePlace, type RecordEntry } from 'kehikot-module-protocol'
import { expectCallerStepConformance } from 'kehikot-module-protocol/testing'

import { answerAsk, asksOf } from '../asks.ts'
import { TICKET, answer, writeTicketFor } from '../doors.ts'
import { STOP, TELL, changesOf, stopped, takeBack, type Stop } from '../life.ts'
import { ID } from '../manifest.ts'
import { ASK } from '../project.ts'
import { CALLER, CALLER_TOOL_NAMES, type CallerDoor } from '../stepTools.ts'
import { askItems } from '../src/asks.ts'
import { realFetch } from './host.ts'
import { held, journeyIn } from '../store.ts'

/** Tools a step's own conversation calls about its step (`stepTools.ts`), "I'm done" (`asks.ts`), and stopping a dropped step's conversation. */

const made: string[] = []
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

const road = {
  slug: 'road',
  title: 'Road',
  steps: [
    { title: 'Draft it', body: '', refs: ['gh#2'], notes: [], part: 'draft' },
    { title: 'Wire it', body: '', refs: ['gh#3'], notes: ['old'], part: 'wire', doneWhen: [{ id: 'tests', text: 'Tests pass', done: false }] },
  ],
  groups: [
    { id: 'draft', heading: 'Draft it', refs: [] },
    { id: 'wire', heading: 'Wire it', refs: [] },
  ],
}

function project() {
  const root = mkdtempSync(join(tmpdir(), 'journeys-step-tools-'))
  made.push(root)
  const dir = join(root, KEHIKOT_DIR, moduleFolder(ID))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'journeys.json'), `${JSON.stringify({ version: 1, journeys: { road } }, null, 2)}\n`)
  const read = (slug = 'road') => journeyIn(held(root), slug)
  const step = (i = 1) => read()!.steps[i] as Record<string, unknown> & { refs: string[]; notes: string[] }
  return { root, dir, read, step }
}

const resolving = ASK.options
beforeAll(() => {
  ASK.options = { env: { KEHIKOT_ORIGINS: 'http://127.0.0.1:1' }, fetch: (async () => new Response(JSON.stringify({ ok: true, project: true, id: 'proj-1234abcd' }), { status: 200 })) as unknown as typeof fetch }
})
afterAll(() => {
  ASK.options = resolving
})

const tells: { place: MessagePlace; body: string }[] = []
const realTell = TELL.tell
beforeAll(() => {
  TELL.tell = async (_project, place, body) => {
    tells.push({ place, body })
    return { ok: true, why: '' }
  }
})
afterAll(() => {
  TELL.tell = realTell
})

/* The host, stood in: the token's place, and the rows asked for. */
const real: CallerDoor = { ...CALLER }
let place: DoorPlace | null = null
const rows: RecordEntry[] = []
let recordSays: Awaited<ReturnType<CallerDoor['record']>> = { ok: true, data: { outcome: 'added', id: 'row-1', why: '' } }
const placeOf = (root: string, step: { module?: string; epic?: string; id?: string } = {}): DoorPlace => ({
  token: 'tok-of-the-step',
  conversation: 'conv-1',
  projectId: '00000000-0000-4000-8000-000000000000',
  project: root,
  epic: 'road',
  parts: ['wire'],
  kehikko: null,
  step: { module: ID, epic: 'road', id: 'wire', ...step },
})
beforeEach(() => {
  CALLER.resolve = async (_query, args) => callerStepOf(place, args)
  CALLER.record = async (_mine, entry) => {
    rows.push(entry)
    return recordSays
  }
})
afterEach(() => {
  Object.assign(CALLER, real)
  place = null
  rows.length = 0
  tells.length = 0
  recordSays = { ok: true, data: { outcome: 'added', id: 'row-1', why: '' } }
})

async function call(name: string, args: Record<string, unknown>) {
  const reply = await answer('POST', '/mcp', new URLSearchParams({ [PLACE_PARAM]: 'tok-of-the-step' }), { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } }, null)
  const result = (reply!.body as { result: { content: { text: string }[]; isError?: boolean; structuredContent?: unknown } }).result
  return { text: result.content.map((one) => one.text).join('\n'), isError: result.isError === true, structured: result.structuredContent }
}

const changeOf = (structured: unknown) => {
  const read = callerStepAnswerSchema.parse(structured)
  expect(read.step).toEqual({ module: ID, epic: 'road', id: 'wire' })
  return read
}

describe('the protocol’s conformance', () => {
  test('listed only to a caller with a step, marked, taking no step, and refusing in its words', async () => {
    Object.assign(CALLER, real)
    /* The stand-in host is on a loopback port: reached with a real fetch, whichever page test stood a store in before. */
    const stood = globalThis.fetch
    globalThis.fetch = realFetch
    try {
      await expectCallerStepConformance({ door: (method, path, query, body) => answer(method, path, query, body, null), tools: CALLER_TOOL_NAMES })
    } finally {
      globalThis.fetch = stood
    }
  })

  test('tools/list names each with acts: caller-step for a caller with a step, and none without', async () => {
    const list = async (withStep: boolean) => {
      CALLER.list = async (tools) => tools.filter((tool) => withStep || tool.acts !== CALLER_STEP)
      const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)
      return (reply!.body as { result: { tools: { name: string; acts?: string }[] } }).result.tools
    }
    const mine = await list(true)
    for (const name of CALLER_TOOL_NAMES) expect(mine.find((tool) => tool.name === name)?.acts).toBe(CALLER_STEP)
    expect(mine.some((tool) => tool.name === 'get_journey')).toBe(true)
    const theirs = await list(false)
    expect(theirs.some((tool) => (CALLER_TOOL_NAMES as string[]).includes(tool.name))).toBe(false)
  })
})

describe('only its own step', () => {
  test('another step, by object, id or epic, is refused in words; nothing is written or recorded', async () => {
    const { root, dir } = project()
    place = placeOf(root)
    const before = readFileSync(join(dir, 'journeys.json'), 'utf8')
    for (const naming of [{ step: { module: ID, epic: 'road', id: 'draft' } }, { step: 'draft' }, { epic: 'lane' }]) {
      const said = await call('link_ref', { ref: '!81', ...naming })
      expect(said.isError).toBe(true)
      expect(said.text).toContain(CALLER_STEP_SAYS.notYours({ module: ID, epic: 'road', id: 'wire' }))
    }
    expect(readFileSync(join(dir, 'journeys.json'), 'utf8')).toBe(before)
    expect(rows).toEqual([])
    expect(changesOf(root)).toEqual([])
  })

  test('a caller with no step, and one with no place, are refused in words', async () => {
    project()
    expect((await call('add_note', { text: 'x' })).text).toContain(CALLER_STEP_SAYS.noPlace)
    place = { ...placeOf('/nowhere'), step: null }
    expect((await call('add_note', { text: 'x' })).text).toContain(CALLER_STEP_SAYS.noStep)
  })

  test('a step another module keeps, or one that is gone, is said; nothing is done', async () => {
    const { root } = project()
    place = placeOf(root, { module: 'kehikot.plans' })
    const theirs = await call('add_note', { text: 'x' })
    expect(theirs.isError).toBe(true)
    expect(theirs.text).toContain('another module keeps')
    place = placeOf(root, { id: 'gone' })
    expect((await call('add_note', { text: 'x' })).text).toContain('is no longer in road')
    expect(rows).toEqual([])
  })
})

describe('each change is a record row with a Take back', () => {
  test('link_ref links, answers the change, records a changed row with the token’s step, and takes back', async () => {
    const { root, step } = project()
    place = placeOf(root)
    const said = await call('link_ref', { ref: '!81' })
    expect(said.isError).toBe(false)
    expect(said.text).toContain('Linked !81 to “Wire it”.')
    expect(step().refs).toEqual(['gh#3', '!81'])
    const read = changeOf(said.structured)
    expect(read.row).toBe('row-1')
    expect(read.change?.takeBack).toEqual({ op: `take_back:${read.change!.id}` })
    expect(read.change?.by).toEqual({ module: ID, session: 'conv-1' })
    expect(rows).toEqual([{ kind: 'changed', text: read.change!.what, takeBack: read.change!.takeBack, session: 'conv-1' }])
    expect((await call('link_ref', { ref: '!81' })).text).toContain('linked to “Wire it” already')
    expect((await call('link_ref', { ref: 'two words' })).isError).toBe(true)
    const back = takeBack(root, read.change!.id, null)
    expect(back.ok).toBe(true)
    expect(step().refs).toEqual(['gh#3'])
    expect(takeBack(root, read.change!.id, null).ok).toBe(false)
  })

  test('unlink_ref takes one off, refuses one that is not there, and takes back', async () => {
    const { root, step } = project()
    place = placeOf(root)
    const missing = await call('unlink_ref', { ref: '!9' })
    expect(missing.isError).toBe(true)
    expect(missing.text).toContain('it links gh#3')
    const said = await call('unlink_ref', { ref: 'gh#3' })
    expect(step().refs).toEqual([])
    expect(takeBack(root, changeOf(said.structured).change!.id, null).ok).toBe(true)
    expect(step().refs).toEqual(['gh#3'])
  })

  test('add_note notes in one line and takes back; a note that was removed since is said', async () => {
    const { root, step } = project()
    place = placeOf(root)
    const said = await call('add_note', { text: '  found the\n bug ' })
    expect(step().notes).toEqual(['old', 'found the bug'])
    const id = changeOf(said.structured).change!.id
    expect(takeBack(root, id, null).ok).toBe(true)
    expect(step().notes).toEqual(['old'])
    const again = changeOf((await call('add_note', { text: 'later' })).structured).change!.id
    await call('add_note', { text: 'and more' })
    expect(takeBack(root, again, null).ok).toBe(true)
    expect(step().notes).toEqual(['old', 'and more'])
    expect((await call('add_note', { text: '' })).isError).toBe(true)
  })

  test('tick_done_when ticks by id, lists the items when the id is not one, and takes back', async () => {
    const { root, step } = project()
    place = placeOf(root)
    const wrong = await call('tick_done_when', { id: 'nope' })
    expect(wrong.isError).toBe(true)
    expect(wrong.text).toContain('tests (“Tests pass”)')
    const said = await call('tick_done_when', { id: 'tests' })
    expect(said.text).toContain('Ticked “Tests pass”')
    expect((step().doneWhen as { done: boolean }[])[0]!.done).toBe(true)
    expect((await call('tick_done_when', { id: 'tests' })).text).toContain('ticked already')
    expect(takeBack(root, changeOf(said.structured).change!.id, null).ok).toBe(true)
    expect((step().doneWhen as { done: boolean }[])[0]!.done).toBe(false)
  })

  test('create_step makes a follow-up in the same epic, or standing alone, each taken back while untouched', async () => {
    const { root, read } = project()
    place = placeOf(root)
    const said = await call('create_step', { title: 'Document it', brief: 'For the next person', ref: '!90' })
    expect(said.text).toContain('at the end of road')
    const added = read()!.steps[2]!
    expect(added).toMatchObject({ title: 'Document it', body: 'For the next person', refs: ['!90'] })
    expect(takeBack(root, changeOf(said.structured).change!.id, null).ok).toBe(true)
    expect(read()!.steps).toHaveLength(2)

    const alone = await call('create_step', { title: 'Tidy the docs', alone: true })
    const slug = 'tidy-the-docs'
    expect(alone.text).toContain(`standing alone, as ${slug}`)
    expect((read(slug) as { alone?: boolean } | null)?.alone).toBe(true)
    expect(takeBack(root, changeOf(alone.structured).change!.id, null).ok).toBe(true)
    expect(read(slug)).toBeNull()

    expect((await call('create_step', { title: '' })).isError).toBe(true)
  })

  test('a changed step since is not taken back, and says so', async () => {
    const { root } = project()
    place = placeOf(root)
    const said = await call('create_step', { title: 'Document it' })
    await call('add_note', { text: 'unrelated' })
    const journey = read(root)
    const steps = journey.steps.map((one, i) => (i === 2 ? { ...one, body: 'edited' } : one))
    writeFileSync(join(root, KEHIKOT_DIR, moduleFolder(ID), 'journeys.json'), `${JSON.stringify({ version: 1, journeys: { road: { ...journey, steps } } }, null, 2)}\n`)
    const back = takeBack(root, changeOf(said.structured).change!.id, null)
    expect(back.ok).toBe(false)
    expect(!back.ok && back.error).toContain('has changed since it was made')
  })
})

function read(root: string) {
  return journeyIn(held(root), 'road')!
}

describe('a host that keeps no record', () => {
  test('an older host is said, and the change is made all the same', async () => {
    const { root, step } = project()
    place = placeOf(root)
    recordSays = { ok: false, why: 'This needs Kehikot with protocol 2.124 or later.', declined: 'host-too-old', reason: 'unknown-method', since: '2.124.0' }
    const said = await call('add_note', { text: 'kept anyway' })
    expect(said.isError).toBe(false)
    expect(said.text).toContain('keeps no record of a step yet')
    expect(changeOf(said.structured).row).toBeNull()
    expect(step().notes).toContain('kept anyway')
  })

  test('a host that declines the row is said in its words', async () => {
    const { root } = project()
    place = placeOf(root)
    recordSays = { ok: true, data: { outcome: 'declined', id: null, why: 'That token does not name this step.' } }
    const said = await call('link_ref', { ref: '!7' })
    expect(said.text).toContain('It is not on the step’s record: That token does not name this step.')
  })
})

describe('im_done', () => {
  const post = (path: string, body: Record<string, unknown>) => answer('POST', path, new URLSearchParams(), { ...body, ticket: writeTicketFor(body.project as string) }, TICKET)

  test('asks once per step, as one Inbox item; Close closes with the agent’s line and tells; the ask goes', async () => {
    const { root, step } = project()
    place = placeOf(root)
    const said = await call('im_done', { line: 'merged in !81' })
    expect(said.isError).toBe(false)
    expect(said.text).toContain('Asked the person to close “Wire it”')
    expect(callerStepAnswerSchema.parse(said.structured).change).toBeUndefined()
    expect(rows).toEqual([{ kind: 'did', text: 'Said it is done: merged in !81', session: 'conv-1' }])
    await call('im_done', { line: 'merged in !82' })
    const asks = asksOf(root)
    expect(asks).toHaveLength(1)
    expect(asks[0]).toMatchObject({ slug: 'road', step: 'wire', part: 'wire', title: 'Wire it', line: 'merged in !82' })
    const items = askItems(asks)
    expect(items).toEqual([expect.objectContaining({ id: `done-ask:${asks[0]!.id}`, state: 'attention', place: { epic: 'road', parts: ['wire'] } }) as never])
    expect(step().marked).toBeUndefined()

    const view = await answer('GET', '/api/journey', new URLSearchParams({ project: root, slug: 'road' }), null, TICKET)
    expect((view!.body as { journey: { asks?: unknown[] } }).journey.asks).toHaveLength(1)

    const closed = await post('/api/ask/close', { project: root, slug: 'road', ask: asks[0]!.id })
    expect(closed!.status).toBe(200)
    expect(step().marked).toMatchObject({ says: 'merged in !82' })
    expect(asksOf(root)).toEqual([])
    expect(tells[0]!.body).toContain('“merged in !82”')
    expect((closed!.body as { journey: { asks?: unknown[] } }).journey.asks).toBeUndefined()
    expect((await post('/api/ask/close', { project: root, slug: 'road', ask: asks[0]!.id }))!.status).toBe(404)
  })

  test('Not yet leaves it open, tells its conversation, and the ask goes', async () => {
    const { root, step } = project()
    place = placeOf(root)
    await call('im_done', { line: 'done, I think' })
    const out = answerAsk(root, asksOf(root)[0]!.id, 'not-yet')
    expect(out.ok).toBe(true)
    expect(out.ok && out.tell?.body).toContain('“not yet”')
    expect(step().marked).toBeUndefined()
    expect(asksOf(root)).toEqual([])
  })

  test('without a line nothing is asked', async () => {
    const { root } = project()
    place = placeOf(root)
    expect((await call('im_done', { line: '  ' })).isError).toBe(true)
    expect(asksOf(root)).toEqual([])
  })
})

describe('drop stops the step’s conversation', () => {
  const answered = (outcome: string, why: string): Stop => ({ outcome: 'answered', why: '', answer: { outcome, why } })
  const at = { epic: 'road', id: 'wire' }

  test('each outcome in words; an older host falls back to telling it', async () => {
    const stopper = (said: Stop) => ({ stop: async () => said })
    expect(await stopped('/p', 'tok', at, stopper(answered('stopped', 'Its conversation was stopped.')))).toBe(' Its conversation was stopped.')
    expect(await stopped('/p', 'tok', at, stopper(answered('cannot', 'Nothing was stopped: the agent in use cannot stop a conversation yet.')))).toBe(' Its conversation was not stopped: Nothing was stopped: the agent in use cannot stop a conversation yet.')
    expect(await stopped('/p', 'tok', at, stopper(answered('notYours', 'Kehikot did not start that conversation for this module.')))).toContain('not stopped: Kehikot did not start that')
    expect(await stopped('/p', 'tok', at, stopper({ outcome: 'declined', why: closedSaid('agent.tasks', 'stop'), answer: null }))).toBe('')
    expect(await stopped('/p', 'tok', at, stopper({ outcome: 'declined', why: 'too old', answer: null, tooOld: true }))).toBe('')
    expect(await stopped('/p', 'tok', at, stopper({ outcome: 'declined', why: 'The person said no.', answer: null }))).toBe(' Its conversation was not stopped: The person said no.')
    expect(await stopped('/p', 'tok', at, stopper({ outcome: 'unavailable', why: 'Nothing answered in time.', answer: null }))).toBe(' Its conversation could not be stopped: Nothing answered in time.')
    expect(await stopped('/p', null, at, stopper(answered('stopped', '')))).toBe('')
  })

  test('drop_step asks the host to stop the conversation for that step, with the caller’s token', async () => {
    const { root, read: readIt } = project()
    const asked: { token: string; forStep: unknown }[] = []
    const realStop = STOP.stop
    STOP.stop = async (_project, token, forStep) => {
      asked.push({ token, forStep })
      return answered('stopped', 'Its conversation was stopped.')
    }
    try {
      const reply = await answer('POST', '/mcp', new URLSearchParams({ [PLACE_PARAM]: 'managersTokenOfTheConversation0123456789' }), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'drop_step', arguments: { project: root, slug: 'road', step: 'wire', says: 'not wanted' } } }, null)
      const text = (reply!.body as { result: { content: { text: string }[] } }).result.content[0]!.text
      expect(text).toContain('Dropped step 2')
      expect(text).toContain('Its conversation was stopped.')
      expect(asked).toEqual([{ token: 'managersTokenOfTheConversation0123456789', forStep: { epic: 'road', id: 'wire' } }])
      expect(readIt()!.steps).toHaveLength(1)
    } finally {
      STOP.stop = realStop
    }
  })
})
