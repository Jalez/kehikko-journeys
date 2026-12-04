import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { KEHIKOT_DIR, moduleFolder, plansIn, type MessagePlace } from 'kehikot-module-protocol'

import { MANIFEST, TICKET, answer, answerAt, writeTicketFor } from '../doors.ts'
import { CHANGES_FILE, TELL, changesOf, closeStep, dropStep, makeEpic, moveOut, placesOf, reopenStep, setAside, stable, takeBack, told } from '../life.ts'
import { ID } from '../manifest.ts'
import { ASK } from '../project.ts'
import { held, journeyIn } from '../store.ts'
import { lineIn } from '../src/life.ts'

/** A step's life on the server: close and reopen, set aside, move out and take back, make an epic, drop; and who is told. */

const made: string[] = []
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

const road = {
  slug: 'road',
  title: 'Road',
  steps: [
    { title: 'Draft it', body: 'Do', refs: ['gh#2'], notes: ['n'], part: 'draft', doneWhen: [{ id: 'a', text: 'A holds', done: true }] },
    { title: 'Wire it', body: '', refs: ['gh#3'], notes: [], part: 'wire', after: ['draft'], blockedBy: ['legal'], phase: 'p1' },
    { title: 'Ship it', body: '', refs: [], notes: [], part: 'ship', under: 'wire' },
  ],
  groups: [
    { id: 'draft', heading: 'Draft it', refs: [] },
    { id: 'wire', heading: 'Wire it', refs: [] },
    { id: 'ship', heading: 'Ship it', refs: [] },
  ],
  phases: [{ id: 'p1', title: 'First' }],
  gates: [{ id: 'legal', kind: 'decision', title: 'Legal decides', state: 'open' }],
}
const lane = {
  slug: 'lane',
  title: 'Lane',
  steps: [{ title: 'Paint it', body: '', refs: [], notes: [], part: 'paint' }],
  groups: [{ id: 'paint', heading: 'Paint it', refs: [] }],
}

function project() {
  const root = mkdtempSync(join(tmpdir(), 'journeys-life-'))
  made.push(root)
  const dir = join(root, KEHIKOT_DIR, moduleFolder(ID))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'journeys.json'), `${JSON.stringify({ version: 1, journeys: { road, lane } }, null, 2)}\n`)
  const read = (slug: string) => journeyIn(held(root), slug)
  const plan = (slug: string) => plansIn(JSON.parse(readFileSync(join(dir, 'steps.json'), 'utf8')))[slug]
  return { root, dir, read, plan }
}

/* Every project a caller names is one a host holds, in a host that is only here. */
const resolving = ASK.options
beforeAll(() => {
  ASK.options = { env: { KEHIKOT_ORIGINS: 'http://127.0.0.1:1' }, fetch: (async () => new Response(JSON.stringify({ ok: true, project: true, id: 'proj-1234abcd' }), { status: 200 })) as unknown as typeof fetch }
})
afterAll(() => {
  ASK.options = resolving
})

const tells: { place: MessagePlace; body: string }[] = []
const realTell = TELL.tell
let tellSays: { ok: boolean; why: string } = { ok: true, why: '' }
beforeAll(() => {
  TELL.tell = async (_project, place, body) => {
    tells.push({ place, body })
    return tellSays
  }
})
afterAll(() => {
  TELL.tell = realTell
})
afterEach(() => {
  tells.length = 0
  tellSays = { ok: true, why: '' }
})

const ok = <T extends { ok: boolean }>(out: T): Extract<T, { ok: true }> => {
  if (!out.ok) throw new Error((out as unknown as { error: string }).error)
  return out as Extract<T, { ok: true }>
}

describe('a line', () => {
  test('is one line, said, and at most the protocol’s length', () => {
    expect(lineIn('  merged in\n !81 ', true)).toEqual({ ok: true, line: 'merged in !81' })
    expect(lineIn('', true).ok).toBe(false)
    expect(lineIn('', false)).toEqual({ ok: true, line: undefined })
    expect(lineIn('x'.repeat(201), true).ok).toBe(false)
  })
})

describe('close and reopen', () => {
  test('close keeps the line on the step, takes set aside off, publishes it, and tells the step’s place', async () => {
    const { root, read, plan } = project()
    ok(setAside(root, 'road', { id: 'draft' }, true))
    const out = ok(closeStep(root, 'road', { id: 'draft' }, 'merged in !81', 'person', new Date('2026-12-04T10:00:00Z')))
    expect(out.said).toContain('Closed step 1 (“Draft it”): “merged in !81”.')
    const step = read('road')!.steps[0] as Record<string, unknown>
    expect(step.marked).toEqual({ at: '2026-12-04T10:00:00.000Z', says: 'merged in !81' })
    expect(step.aside).toBeUndefined()
    expect(plan('road')!.steps[0]!.marked).toEqual({ at: '2026-12-04T10:00:00.000Z', says: 'merged in !81' })
    expect(plan('road')!.steps[0]!.aside).toBeUndefined()
    expect(await told(root, out.tell)).toBe(' Its conversation was told.')
    expect(tells).toEqual([{ place: { epic: 'road', parts: ['draft'], space: ['road', 'draft'] }, body: expect.stringContaining('“merged in !81”') as never }])
  })

  test('without a line nothing is closed', () => {
    const { root, read } = project()
    for (const says of ['', '   ', undefined, 'x'.repeat(201)]) expect(closeStep(root, 'road', { id: 'draft' }, says, 'agent').ok).toBe(false)
    expect((read('road')!.steps[0] as Record<string, unknown>).marked).toBeUndefined()
  })

  test('reopen takes the mark off and tells; a step that is not closed is said', async () => {
    const { root, read, plan } = project()
    ok(closeStep(root, 'road', { position: 2 }, 'not needed after all', 'agent'))
    const out = ok(reopenStep(root, 'road', { position: 2 }, 'person'))
    expect((read('road')!.steps[1] as Record<string, unknown>).marked).toBeUndefined()
    expect(plan('road')!.steps[1]!.marked).toBeUndefined()
    expect(out.tell?.body).toContain('reopened')
    const again = ok(reopenStep(root, 'road', { position: 2 }, 'person'))
    expect(again.said).toContain('is not closed')
    expect(again.tell).toBeNull()
  })

  test('a closed step is done for what comes next, whatever its issue says', async () => {
    const { root } = project()
    const next = async () => {
      const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'next_step', arguments: { project: root, slug: 'lane' } } }, null)
      return (reply!.body as { result: { content: { text: string }[] } }).result.content[0]!.text
    }
    expect(await next()).toContain('“Paint it”')
    ok(closeStep(root, 'lane', { id: 'paint' }, 'done by hand', 'person'))
    expect(await next()).toContain('Every step of this journey is done.')
  })
})

describe('set aside', () => {
  test('is kept with when, published, passed over by next_step, and resumed', async () => {
    const { root, read, plan } = project()
    const out = ok(setAside(root, 'lane', { id: 'paint' }, true, new Date('2026-12-04T11:00:00Z')))
    expect(out.said).toContain('aside')
    expect((read('lane')!.steps[0] as Record<string, unknown>).aside).toEqual({ at: '2026-12-04T11:00:00.000Z' })
    expect(plan('lane')!.steps[0]!.aside).toEqual({ at: '2026-12-04T11:00:00.000Z' })
    const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'next_step', arguments: { project: root, slug: 'lane' } } }, null)
    expect((reply!.body as { result: { content: { text: string }[] } }).result.content[0]!.text).toContain('set aside')
    expect(ok(setAside(root, 'lane', { id: 'paint' }, true)).said).toContain('already')
    ok(setAside(root, 'lane', { id: 'paint' }, false))
    expect((read('lane')!.steps[0] as Record<string, unknown>).aside).toBeUndefined()
    expect(plan('lane')!.steps[0]!.aside).toBeUndefined()
  })

  test('a closed step is not set aside', () => {
    const { root } = project()
    ok(closeStep(root, 'lane', { id: 'paint' }, 'done', 'person'))
    const out = setAside(root, 'lane', { id: 'paint' }, true)
    expect(out.ok).toBe(false)
  })
})

describe('move out, and take back', () => {
  test('to another journey: the step keeps its words, leaves what only meant something where it was, and can be taken back exactly', () => {
    const { root, read } = project()
    const before = { road: stable(read('road')), lane: stable(read('lane')) }
    const out = ok(moveOut(root, 'road', { id: 'wire' }, { slug: 'lane' }, 'agent'))
    expect(out.said).toContain('Moved step 2 (“Wire it”) out of road to the end of lane.')
    expect(read('road')!.steps.map((one) => one.title)).toEqual(['Draft it', 'Ship it'])
    const landed = read('lane')!.steps[1] as Record<string, unknown>
    expect(landed.title).toBe('Wire it')
    expect(landed.refs).toEqual(['gh#3'])
    expect(landed.part).toBe('wire')
    for (const gone of ['after', 'blockedBy', 'phase', 'under']) expect(landed[gone]).toBeUndefined()
    expect(landed.movedFrom).toEqual([{ epic: 'road', part: 'wire' }])
    expect(out.change).toMatchObject({ kind: 'moved', by: 'agent', seen: false, said: 'An agent moved “Wire it” from road to lane.' })
    expect(changesOf(root)).toHaveLength(1)
    const back = ok(takeBack(root, out.change!.id, 'road'))
    expect(back.said).toContain('is in road again')
    expect(stable(read('road'))).toBe(before.road)
    expect(stable(read('lane'))).toBe(before.lane)
    expect(changesOf(root)).toEqual([])
    expect(takeBack(root, out.change!.id, 'road').ok).toBe(false)
  })

  test('not taken back once the step has changed where it went', () => {
    const { root, read } = project()
    const out = ok(moveOut(root, 'road', { id: 'draft' }, { slug: 'lane' }, 'person'))
    expect(out.change?.seen).toBe(true)
    ok(closeStep(root, 'lane', { id: 'draft' }, 'merged', 'person'))
    const back = takeBack(root, out.change!.id, 'road')
    expect(back.ok).toBe(false)
    if (!back.ok) expect(back.error).toContain('has changed in lane')
    expect(read('road')!.steps).toHaveLength(2)
  })

  test('refused with nothing moved: no target, itself, a journey that is not there', () => {
    const { root, read } = project()
    const was = stable(read('road'))
    for (const to of [{}, { slug: 'road' }, { slug: 'nowhere' }]) expect(moveOut(root, 'road', { id: 'draft' }, to, 'agent').ok).toBe(false)
    expect(moveOut(root, 'road', { id: 'gone' }, { slug: 'lane' }, 'agent').ok).toBe(false)
    expect(stable(read('road'))).toBe(was)
    expect(changesOf(root)).toEqual([])
  })

  test('to stand alone: a journey of its own; taken back, that journey goes', () => {
    const { root, read } = project()
    const out = ok(moveOut(root, 'road', { id: 'ship' }, { alone: true }, 'agent'))
    expect(out.said).toContain('to stand alone, as ship-it')
    const alone = read('ship-it') as Record<string, unknown> & { steps: { title: string }[] }
    expect(alone.alone).toBe(true)
    expect(alone.title).toBe('Ship it')
    expect(alone.steps.map((one) => one.title)).toEqual(['Ship it'])
    expect(out.change?.said).toBe('An agent moved “Ship it” out of road to stand alone.')
    ok(takeBack(root, out.change!.id, null))
    expect(read('ship-it')).toBeNull()
    expect(read('road')!.steps.map((one) => one.title)).toEqual(['Draft it', 'Wire it', 'Ship it'])
  })
})

describe('make an epic of a standalone step', () => {
  test('it becomes an epic, its conversation is told it manages it where it was started, and Take back works while nothing happened', async () => {
    const { root, read } = project()
    const moved = ok(moveOut(root, 'road', { id: 'ship' }, { alone: true }, 'person'))
    expect(makeEpic(root, 'road', 'person').ok).toBe(false)
    const out = ok(makeEpic(root, 'ship-it', 'agent'))
    expect((read('ship-it') as Record<string, unknown>).alone).toBeUndefined()
    expect(out.tell?.body).toContain('this conversation is its manager')
    expect(out.tell?.places).toEqual([
      { epic: 'ship-it', parts: ['ship'], space: ['ship-it', 'ship'] },
      { epic: 'road', parts: ['ship'], space: ['road', 'ship'] },
    ])
    await told(root, out.tell)
    expect(tells).toHaveLength(2)
    ok(takeBack(root, out.change!.id, 'ship-it'))
    expect((read('ship-it') as Record<string, unknown>).alone).toBe(true)
    expect(changesOf(root).map((one) => one.id)).toEqual([moved.change!.id])
  })

  test('once something happened in the epic, it stays one', () => {
    const { root, read } = project()
    ok(moveOut(root, 'road', { id: 'ship' }, { alone: true }, 'person'))
    const out = ok(makeEpic(root, 'ship-it', 'person'))
    ok(setAside(root, 'ship-it', { position: 1 }, true))
    const back = takeBack(root, out.change!.id, 'ship-it')
    expect(back.ok).toBe(false)
    if (!back.ok) expect(back.error).toContain('Something has happened in ship-it')
    expect((read('ship-it') as Record<string, unknown>).alone).toBeUndefined()
  })
})

describe('drop', () => {
  test('takes the step out with a line and tells its conversation to stop and close', async () => {
    const { root, read } = project()
    expect(dropStep(root, 'lane', { id: 'paint' }, '', 'person').ok).toBe(false)
    const out = ok(dropStep(root, 'lane', { id: 'paint' }, 'the wall is coming down', 'person'))
    expect(out.said).toContain('Dropped step 1 (“Paint it”): “the wall is coming down”.')
    expect(read('lane')!.steps).toEqual([])
    expect(out.tell?.body).toContain('close this conversation')
    expect(await told(root, out.tell)).toBe(' Its conversation was told.')
    expect(tells[0]!.place).toEqual({ epic: 'lane', parts: ['paint'], space: ['lane', 'paint'] })
  })
})

describe('telling', () => {
  test('a step in no part has no conversation of its own to tell; a refusal is said', async () => {
    expect(placesOf('road', { title: 'x' })).toEqual([])
    expect(await told('/p', { places: [], body: 'b' })).toContain('no conversation of its own')
    tellSays = { ok: false, why: 'Kehikot is too old.' }
    expect(await told('/p', { places: [{ epic: 'road', parts: ['a'] }], body: 'b' })).toBe(' Its conversation could not be told: Kehikot is too old.')
    expect(await told('/p', null)).toBe('')
  })
})

describe('the MCP door', () => {
  const tool = async (name: string, args: Record<string, unknown>) => {
    const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } }, null)
    return (reply!.body as { result: { content: { text: string }[] } }).result.content[0]!.text
  }

  test('lists each tool with what it can do, and the manifest declares telling', () => {
    const list = (answerAt('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)!.body as { result: { tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint?: boolean } }[] } }).result.tools
    const named = (name: string) => list.find((one) => one.name === name)!
    for (const name of ['close_step', 'reopen_step', 'set_aside', 'move_step_out', 'make_epic', 'drop_step', 'take_back']) expect(named(name).annotations.readOnlyHint).toBe(false)
    expect(named('drop_step').annotations.destructiveHint).toBe(true)
    expect(named('close_step').annotations.destructiveHint).toBe(false)
    expect(MANIFEST.declares.uses).toContain('agents:message')
  })

  test('close, move out with its change id, get_journey saying both, and take_back', async () => {
    const { root, read } = project()
    expect(await tool('close_step', { project: root, slug: 'road', step: 'draft' })).toContain('Say why')
    expect(await tool('close_step', { project: root, slug: 'road', says: 'x' })).toContain('Which step?')
    const closed = await tool('close_step', { project: root, slug: 'road', step: 'draft', says: 'merged in !81' })
    expect(closed).toContain('Closed step 1')
    expect(closed).toContain('Its conversation was told.')
    const moved = await tool('move_step_out', { project: root, slug: 'road', step: 'ship', to: 'lane' })
    const id = /The change is ([0-9a-f]+)\./.exec(moved)![1]!
    const said = await tool('get_journey', { project: root, slug: 'road' })
    expect(said).toContain('closed 20')
    expect(said).toContain(`change ${id}`)
    expect(await tool('take_back', { project: root, change: id })).toContain('is in road again')
    expect(read('road')!.steps.map((one) => one.title)).toEqual(['Draft it', 'Wire it', 'Ship it'])
    expect(await tool('set_aside', { project: root, slug: 'road', step: 'wire' })).toContain('aside')
    expect(await tool('set_aside', { project: root, slug: 'road', step: 'wire', aside: false })).toContain('Resumed')
    expect(await tool('drop_step', { project: root, slug: 'lane', position: 1, says: 'not wanted' })).toContain('Dropped')
  })
})

describe('the page’s doors', () => {
  const post = (path: string, body: Record<string, unknown>, ticket: string | null = TICKET) => answer('POST', path, new URLSearchParams(), body, ticket)

  test('refuse a write without this page’s tickets, and answer the journey with what can be taken back', async () => {
    const { root, dir } = project()
    expect((await post('/api/step/close', { project: root, slug: 'road', step: 'draft', says: 'x', ticket: 'nope' }))!.status).toBe(403)
    expect(changesOf(root)).toEqual([])
    const ticket = writeTicketFor(root)!
    const closed = await post('/api/step/close', { project: root, slug: 'road', step: 'draft', says: 'done', ticket })
    expect(closed!.status).toBe(200)
    expect((closed!.body as { said: string }).said).toContain('Its conversation was told.')
    const moved = (await post('/api/step/move-out', { project: root, slug: 'road', step: 'wire', to: 'lane', ticket }))!.body as { journey: { steps: unknown[]; changes: { id: string; seen: boolean }[] }; change: { id: string } }
    expect(moved.journey.steps).toHaveLength(2)
    expect(moved.journey.changes).toEqual([expect.objectContaining({ id: moved.change.id, seen: true })])
    expect(existsSync(join(dir, 'local', CHANGES_FILE))).toBe(true)
    expect(readFileSync(join(dir, 'local', '.gitignore'), 'utf8')).toBe('*\n')
    const back = (await post('/api/change/take-back', { project: root, slug: 'road', change: moved.change.id, ticket }))!.body as { journey: { slug: string; steps: unknown[]; changes?: unknown } }
    expect(back.journey.slug).toBe('road')
    expect(back.journey.steps).toHaveLength(3)
    expect(back.journey.changes).toBeUndefined()
    const agent = ok(moveOut(root, 'road', { id: 'ship' }, { slug: 'lane' }, 'agent'))
    expect((await post('/api/change/put-away', { project: root, change: agent.change!.id, ticket }))!.status).toBe(200)
    expect(changesOf(root)[0]!.seen).toBe(true)
    expect((await post('/api/step/aside', { project: root, slug: 'road', step: 'draft', aside: true, ticket }))!.status).toBe(400)
  })
})
