import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { KEHIKOT_DIR, SERVICE_CALL_SAYS, callDeclined, callUnavailable, moduleFolder, type ServicesCallResult } from 'kehikot-module-protocol'
import { fakeServiceHost, fakeServiceProvider, type FakeServiceHost, type FakeServiceHostOptions, type FakeServiceProvider } from 'kehikot-module-protocol/testing'

import { MANIFEST, TICKET, answer, answerAt, writeTicketFor } from '../doors.ts'
import { ID } from '../manifest.ts'
import { ASK } from '../project.ts'
import { briefOf } from '../src/brief.ts'
import { START, askToStart, askedSteps, keepAsked } from '../starts.ts'

/** Starting a step on the server: `start_step` through the host's `services.call`, and what is kept of it. */

const made: string[] = []
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

const TOKEN = 'a-place-token-of-this-conversation'
const road = {
  slug: 'road',
  title: 'Road',
  goal: 'Get there',
  steps: [
    { title: 'Draft it', body: 'Do', refs: ['gh#2'], notes: [], part: 'draft' },
    { title: 'Wire it', body: '', refs: ['gh#3'], notes: [], part: 'wire', after: ['draft'] },
  ],
  groups: [
    { id: 'draft', heading: 'Draft it', refs: [] },
    { id: 'wire', heading: 'Wire it', refs: [] },
  ],
}

function project(journey: Record<string, unknown> = road) {
  const root = mkdtempSync(join(tmpdir(), 'journeys-start-'))
  made.push(root)
  const dir = join(root, KEHIKOT_DIR, moduleFolder(ID))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'journeys.json'), `${JSON.stringify({ version: 1, journeys: { [journey.slug as string]: journey } }, null, 2)}\n`)
  const local = join(dir, 'local')
  const starts = join(local, 'starts.json')
  /** The file as somebody left it, before anything is kept. */
  const left = (text: string) => {
    mkdirSync(local, { recursive: true })
    writeFileSync(starts, text)
  }
  return { root, dir, local, starts, left }
}

const call = async (args: Record<string, unknown>, token: string | null = TOKEN) => {
  const query = new URLSearchParams(token ? { 'kehikot-place': token } : {})
  const reply = await answer('POST', '/mcp', query, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'start_step', arguments: args } }, null)
  const body = reply!.body as { id: number; result: { content: { text: string }[] } }
  expect(body.id).toBe(7)
  return body.result.content[0]!.text
}

const asks: { project: string; token: string; body: { title: string; brief: string; step?: { epic: string; id: string } } }[] = []
/* Every project a caller names is one a host holds, in a host that is only here: no real one is asked. */
const resolving = ASK.options
beforeAll(() => {
  ASK.options = { env: { KEHIKOT_ORIGINS: 'http://127.0.0.1:1' }, fetch: (async () => new Response(JSON.stringify({ ok: true, project: true, id: 'proj-1234abcd' }), { status: 200 })) as unknown as typeof fetch }
})
afterAll(() => {
  ASK.options = resolving
})
const real = START.ask
const says = (said: ServicesCallResult | Promise<ServicesCallResult>) => {
  START.ask = async (at, token, body) => {
    asks.push({ project: at, token, body })
    return said
  }
}
const started: ServicesCallResult = { outcome: 'answered', why: '', answer: { outcome: 'started', pending: true, why: '' } }
afterEach(() => {
  START.ask = real
  asks.length = 0
})

describe('start_step', () => {
  test('is a tool that does something, and the manifest declares the one capability it takes', () => {
    const list = (answerAt('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)!.body as { result: { tools: { name: string; annotations: { readOnlyHint: boolean }; inputSchema: { properties: object } }[] } }).result.tools
    const tool = list.find((one) => one.name === 'start_step')!
    expect(tool.annotations.readOnlyHint).toBe(false)
    expect(Object.keys(tool.inputSchema.properties).sort()).toEqual(['placeToken', 'position', 'project', 'slug', 'step'])
    expect(MANIFEST.declares.uses).toContain('services:call')
  })

  test('asks once, for the conversation’s token, with the title and brief of the plan and the step it is for, and nothing else', async () => {
    const { root, dir } = project()
    const before = readFileSync(join(dir, 'journeys.json'), 'utf8')
    says(started)
    const said = await call({ project: root, slug: 'road', step: 'wire' })
    const { title, brief } = briefOf(road as never, 1)!
    expect(asks).toEqual([{ project: expect.any(String) as never, token: TOKEN, body: { title, brief, step: { epic: 'road', id: 'wire' } } }])
    expect(said).toContain('An agent took step 2 of road, “Wire it”')
    expect(said).toContain('does not say it started')
    /* The plan is not touched; that it was asked for is kept beside it. */
    expect(readFileSync(join(dir, 'journeys.json'), 'utf8')).toBe(before)
    expect(askedSteps(root, 'road')).toEqual({ wire: { at: expect.any(String) as never, by: 'agent', came: 'accepted' } })
  })

  test('by position too, and a step that is not there is said, with nothing asked', async () => {
    const { root } = project()
    says(started)
    expect(await call({ project: root, slug: 'road', position: 1 })).toContain('step 1 of road')
    asks.length = 0
    for (const args of [{ step: 'gone' }, { position: 0 }, { position: 3 }, { position: 1.5 }, { position: 'x' }, {}]) {
      expect(await call({ project: root, slug: 'road', ...args })).toContain('Nothing was asked.')
    }
    expect(await call({ project: root, slug: 'none', step: 'wire' })).toContain('no journey')
    expect(await call({ slug: 'road', step: 'wire' })).toContain('which project?')
    expect(asks).toEqual([])
    expect(await call({ project: root, slug: 'road', step: 'draft', agent: 'x', folder: '/tmp', title: 'mine', brief: 'mine' })).toContain('An agent took')
    expect(Object.keys(asks[0]!.body).sort()).toEqual(['brief', 'step', 'title'])
    expect(asks[0]!.body.step).toEqual({ epic: 'road', id: 'draft' })
    expect(asks[0]!.body.brief).not.toContain('mine')
  })

  test('with no place it asks nothing and says what to do; a key in words is the token', async () => {
    const { root, starts } = project()
    says(started)
    const said = await call({ project: root, slug: 'road', step: 'wire' }, null)
    expect(said).toContain('Nothing was asked')
    expect(said).toContain('placeToken')
    expect(asks).toEqual([])
    expect(existsSync(starts)).toBe(false)
    await call({ project: root, slug: 'road', step: 'wire', placeToken: 'a-key-that-was-given-in-words' }, null)
    expect(asks[0]!.token).toBe('a-key-that-was-given-in-words')
    asks.length = 0
    /* The door's own token wins over one that was said. */
    await call({ project: root, slug: 'road', step: 'draft', placeToken: 'a-key-that-was-given-in-words' })
    expect(asks[0]!.token).toBe(TOKEN)
  })

  test('steps kept elsewhere are not started from here', async () => {
    const { root } = project({ slug: 'paper', title: 'Paper', steps: [], stepsFrom: { projector: 'paper', where: 'paper/main.tex', why: '' } })
    says(started)
    expect(await call({ project: root, slug: 'paper', position: 1 })).toContain('paper/main.tex')
    expect(asks).toEqual([])
  })

  test('each answer is said in the host’s words, and only what may have been done is kept', async () => {
    for (const [said, words, came] of [
      [callDeclined('Agents may not start agents here: the person said never.'), ['Not started', 'the person said never'], null],
      [callUnavailable('No agent that starts work is on this kehikko.'), ['could not be asked for', 'No agent that starts work'], null],
      [callUnavailable(SERVICE_CALL_SAYS.none), ['could not be asked for', SERVICE_CALL_SAYS.none], null],
      [callUnavailable(SERVICE_CALL_SAYS.late), ['not known whether', 'Do not ask again on your own'], 'unknown'],
      [callUnavailable(SERVICE_CALL_SAYS.unreadable), ['not known whether'], 'unknown'],
      [callUnavailable(SERVICE_CALL_SAYS.oversized), ['not known whether'], 'unknown'],
      [{ outcome: 'answered', why: '', answer: { outcome: 'declined', why: 'Its program is not installed.' } }, ['would not take', 'Its program is not installed.'], null],
      [{ outcome: 'asked', why: '', answer: null }, ['asked the person'], 'dialog'],
      [started, ['An agent took'], 'accepted'],
    ] as [ServicesCallResult, string[], string | null][]) {
      const { root } = project()
      says(said)
      const text = await call({ project: root, slug: 'road', step: 'wire' })
      for (const word of words) expect(text).toContain(word)
      expect(text.startsWith('An agent took')).toBe(came === 'accepted')
      expect(askedSteps(root, 'road').wire?.came ?? null).toBe(came as never)
    }
  })

  test('the same step asked twice in one breath is asked once; another step is asked', async () => {
    const { root } = project()
    let let_go = () => {}
    const held = new Promise<ServicesCallResult>((done) => (let_go = () => done(started)))
    says(held)
    const first = call({ project: root, slug: 'road', step: 'wire' })
    while (!asks.length) await Bun.sleep(1)
    expect(await call({ project: `${root}/`, slug: 'road', position: 2 })).toContain('is being asked for already')
    const other = call({ project: root, slug: 'road', step: 'draft' })
    while (asks.length < 2) await Bun.sleep(1)
    let_go()
    expect(await first).toContain('An agent took step 2')
    expect(await other).toContain('An agent took step 1')
    expect(asks).toHaveLength(2)
    await call({ project: root, slug: 'road', step: 'wire' })
    expect(asks).toHaveLength(3)
  })

  test('a brief that was cut says so to the one who asked', async () => {
    const { root } = project({ ...road, steps: [{ ...road.steps[0], body: 'x '.repeat(9000) }] })
    says(started)
    expect(await call({ project: root, slug: 'road', step: 'draft' })).toContain('cut to fit: the step’s text is not whole there')
  })

  test('an ask that throws is said, and the step can be asked again', async () => {
    const { root } = project()
    START.ask = async () => {
      throw new Error('no such luck')
    }
    expect(await call({ project: root, slug: 'road', step: 'wire' })).toContain('could not be asked')
    says(started)
    expect(await call({ project: root, slug: 'road', step: 'wire' })).toContain('An agent took')
  })

  test('the door that does not wait asks nothing', () => {
    says(started)
    const text = (answerAt('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'start_step', arguments: { project: '/', slug: 'road', step: 'wire' } } }, null)!.body as { result: { content: { text: string }[] } }).result.content[0]!.text
    expect(text).toContain('Nothing was asked')
    expect(asks).toEqual([])
  })
})

describe('through a host', () => {
  /* The protocol's stand-in host and provider, on ports the system gives, over the real `askHost`. The document's
     `fetch` (and the stand-in store another file leaves there) is not a server's, so a server's stands in. */
  let was: typeof fetch
  let origins: string | undefined
  beforeAll(() => {
    was = globalThis.fetch
    origins = process.env.KEHIKOT_ORIGINS
  })
  const open: { close(): Promise<void> }[] = []
  afterEach(async () => {
    globalThis.fetch = was
    if (origins === undefined) delete process.env.KEHIKOT_ORIGINS
    else process.env.KEHIKOT_ORIGINS = origins
    for (const one of open.splice(0)) await one.close()
  })

  async function world(how: FakeServiceHostOptions = {}): Promise<{ root: string; host: FakeServiceHost; provider: FakeServiceProvider }> {
    const { root } = project()
    let host: FakeServiceHost
    const provider = await fakeServiceProvider({ hosts: () => host.origin })
    host = await fakeServiceHost({
      provider: () => ({ origin: provider.origin, start: provider.tasks.start }),
      conversations: new Map([
        [TOKEN, { project: root, place: { epic: 'road', parts: [], kehikko: null }, session: 'me' }],
        ['a-conversation-of-another-project', { project: '/elsewhere', place: { epic: 'x', parts: [], kehikko: null }, session: 'other' }],
      ]),
      ...how,
    })
    open.push(host, provider)
    /* Without the document's own kind of signal, which the runtime's fetch does not take; the stand-ins bound their waits themselves. */
    globalThis.fetch = ((url: string, init: RequestInit = {}) => Bun.fetch(url, { ...init, signal: undefined })) as typeof fetch
    process.env.KEHIKOT_ORIGINS = host.origin
    return { root, host, provider }
  }
  const at = (root: string, step = 'wire') => ({ project: root, slug: 'road', step, position: 2, title: 'Wire it' })
  const body = { title: 'Step 2: Wire it', brief: briefOf(road as never, 1)!.brief }

  test('it starts one task, with the host saying the project and the place, and the asker the host knows', async () => {
    const { root, host, provider } = await world()
    expect(await askToStart(at(root), TOKEN, body)).toContain('An agent took step 2')
    expect(host.relayed).toHaveLength(1)
    expect(provider.started).toHaveLength(1)
    expect(provider.started[0]!.request).toEqual({ ...body, project: root, place: { epic: 'road', parts: [], kehikko: null }, asker: { module: ID, session: 'me' } })
  })

  test('a token nobody knows, and one of another project, are declined there and start nothing', async () => {
    const { root, provider } = await world()
    expect(await askToStart(at(root), 'a-token-that-nobody-ever-issued', body)).toContain('Not started: Kehikot declined')
    expect(await askToStart(at(root), 'a-conversation-of-another-project', body)).toContain('another project')
    expect(provider.started).toEqual([])
    expect(askedSteps(root, 'road')).toEqual({})
  })

  test('past the host’s limits it is declined in the host’s words, and nothing here asks again', async () => {
    const { root, provider, host } = await world({ most: 1 })
    await askToStart(at(root), TOKEN, body)
    expect(await askToStart(at(root, 'draft'), TOKEN, body)).toContain('as many tasks here as they may')
    expect(provider.started).toHaveLength(1)
    expect(host.relayed).toHaveLength(1)
  })

  test('an older host, one that did not grant it, and none at all are each said in words', async () => {
    const older = await world({ relays: false })
    expect(await askToStart(at(older.root), TOKEN, body)).toMatch(/Not started.*This needs Kehikot with protocol 2\.116 or later/)
    const ungranted = await world({ grants: () => false })
    expect(await askToStart(at(ungranted.root), TOKEN, body)).toContain('Not started: Kehikot declined')
    await ungranted.host.close()
    expect(await askToStart(at(ungranted.root), TOKEN, body)).toContain('No Kehikot host answered')
    expect(older.provider.started.length + ungranted.provider.started.length).toBe(0)
  })

  test('a provider that answers late, garbled, oversized or with a no is never read as started', async () => {
    for (const behaviour of ['late', 'garbled', 'oversized', 'declines', 'refuses', 'wordless', 'other', 'elsewhere'] as const) {
      const { root, provider } = await world({ providerMs: 150 })
      provider.behaviour = behaviour
      const said = await askToStart(at(root), TOKEN, body)
      expect(said.startsWith('An agent took')).toBe(false)
      expect(said).not.toContain('127.0.0.1')
      expect(provider.started.length).toBe(1)
    }
  })
})

describe('what is kept', () => {
  test('the last ask per step, beside the plan, with what others wrote in the file left as it is', () => {
    const { root, starts, left } = project()
    left(JSON.stringify({ version: 9, more: 1, epics: { other: { x: { odd: true } }, road: { draft: { at: '2026-01-01T00:00:00.000Z', by: 'person', came: 'dialog', note: 'n' } } } }))
    expect(keepAsked(root, 'road', 'wire', 'person', 'dialog', new Date('2026-11-30T10:00:00Z'))).toBeNull()
    expect(keepAsked(root, 'road', 'wire', 'agent', 'accepted', new Date('2026-11-30T11:00:00Z'))).toBeNull()
    expect(JSON.parse(readFileSync(starts, 'utf8'))).toEqual({
      version: 1,
      more: 1,
      epics: { other: { x: { odd: true } }, road: { draft: { at: '2026-01-01T00:00:00.000Z', by: 'person', came: 'dialog', note: 'n' }, wire: { at: '2026-11-30T11:00:00.000Z', by: 'agent', came: 'accepted' } } },
    })
    expect(askedSteps(root, 'road')).toEqual({ draft: { at: '2026-01-01T00:00:00.000Z', by: 'person', came: 'dialog' }, wire: { at: '2026-11-30T11:00:00.000Z', by: 'agent', came: 'accepted' } })
  })

  test('a file that cannot be read is left as it is, and said', () => {
    const { root, starts, left } = project()
    left('{ not json')
    expect(askedSteps(root, 'road')).toEqual({})
    expect(keepAsked(root, 'road', 'wire', 'person', 'dialog')).toContain('could not be read')
    expect(readFileSync(starts, 'utf8')).toBe('{ not json')
  })

  test('a file that is a link out of the project is neither read nor written', () => {
    const { root, local, starts } = project()
    mkdirSync(local)
    const outside = join(mkdtempSync(join(tmpdir(), 'journeys-outside-')), 'starts.json')
    made.push(join(outside, '..'))
    const text = JSON.stringify({ version: 1, epics: { road: { wire: { at: '2026-01-01T00:00:00.000Z', by: 'agent', came: 'accepted' } } } })
    writeFileSync(outside, text)
    symlinkSync(outside, starts)
    expect(askedSteps(root, 'road')).toEqual({})
    expect(keepAsked(root, 'road', 'wire', 'person', 'dialog')).toContain('outside the project')
    expect(readFileSync(outside, 'utf8')).toBe(text)
  })

  test('is never committed where .kehikot is shared: git sees the plan and nothing of this', () => {
    const { root, dir, local } = project()
    const git = (...args: string[]) => Bun.spawnSync(['git', '-C', root, ...args], { env: { PATH: process.env.PATH ?? '', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } }).stdout.toString()
    git('init', '-q')
    expect(keepAsked(root, 'road', 'wire', 'person', 'dialog')).toBeNull()
    expect(readFileSync(join(local, '.gitignore'), 'utf8')).toBe('*\n')
    const seen = git('status', '--porcelain', '--untracked-files=all')
    expect(seen).toContain('.kehikot/journeys/journeys.json')
    expect(seen).not.toContain('local')
    expect(existsSync(join(dir, '.gitignore'))).toBe(false)
  })

  test('where that folder is not kept out of git, or leads out of the project, nothing is kept', () => {
    const open = project()
    mkdirSync(open.local)
    writeFileSync(join(open.local, '.gitignore'), '!starts.json\n')
    expect(keepAsked(open.root, 'road', 'wire', 'person', 'dialog')).toContain('keeps that folder out of git')
    expect(existsSync(open.starts)).toBe(false)
    expect(readFileSync(join(open.local, '.gitignore'), 'utf8')).toBe('!starts.json\n')

    const linked = project()
    const outside = mkdtempSync(join(tmpdir(), 'journeys-outside-'))
    made.push(outside)
    symlinkSync(outside, linked.local)
    expect(keepAsked(linked.root, 'road', 'wire', 'person', 'dialog')).toContain('outside the project')
    expect(existsSync(join(outside, 'starts.json'))).toBe(false)
    expect(existsSync(join(outside, '.gitignore'))).toBe(false)
  })

  test('no project, no such slug, no id: nothing is written, in words', () => {
    const { root, starts } = project()
    for (const [at, slug, step] of [[null, 'road', 'wire'], ['relative', 'road', 'wire'], [root, '../x', 'wire'], [root, 'road', ''], [root, 'road', '__proto__'], [root, 'constructor!', 'wire']] as [string | null, string, string][]) {
      expect(keepAsked(at, slug, step, 'person', 'dialog')).toContain('could not be kept')
    }
    expect(existsSync(starts)).toBe(false)
  })

  test('junk in it is no ask', () => {
    const { root, left } = project()
    left(JSON.stringify({ epics: { road: { wire: { at: 'yesterday', by: 'agent', came: 'accepted' }, draft: { at: '2026-01-01T00:00:00Z', by: 'agent', came: 'running' }, 'x y': { at: '2026-01-01T00:00:00Z', by: 'agent', came: 'accepted' } } } }))
    expect(askedSteps(root, 'road')).toEqual({})
  })

  test('the page’s press is kept by the page’s ticket only, for a step that is there, and read back with the journey', () => {
    const { root, starts } = project()
    const post = (body: Record<string, unknown>, ticket: string | null = writeTicketFor(root)) => answerAt('POST', '/api/step/asked', new URLSearchParams(), { project: root, ticket, slug: 'road', ...body }, TICKET)!
    expect(post({ step: 'wire' }, 'forged').status).toBe(403)
    expect(post({ step: 'gone' }).status).toBe(404)
    expect(post({ step: '' }).status).toBe(404)
    expect(post({ step: 'wire', slug: 'none' }).status).toBe(404)
    expect(existsSync(starts)).toBe(false)
    const kept = post({ step: 'wire', came: 'running', by: 'agent', at: '1999-01-01T00:00:00Z' })
    expect(kept.status).toBe(200)
    const starts_ = (kept.body as { journey: { starts: Record<string, { at: string; by: string; came: string }> } }).journey.starts
    expect(starts_.wire).toMatchObject({ by: 'person', came: 'dialog' })
    expect(Date.parse(starts_.wire!.at)).toBeGreaterThan(Date.parse('2020-01-01'))
    const read = (answerAt('GET', '/api/journey', new URLSearchParams({ project: root, slug: 'road' }), null, null)!.body as { journey: { starts?: unknown } }).journey
    expect(read.starts).toEqual(starts_)
  })

  test('a step that is gone is not said, and a journey nobody asked for reads as ever', () => {
    const { root } = project()
    const read = () => (answerAt('GET', '/api/journey', new URLSearchParams({ project: root, slug: 'road' }), null, null)!.body as { journey: Record<string, unknown> }).journey
    expect(read()).not.toHaveProperty('starts')
    keepAsked(root, 'road', 'removed', 'person', 'dialog')
    expect(read()).not.toHaveProperty('starts')
  })
})
