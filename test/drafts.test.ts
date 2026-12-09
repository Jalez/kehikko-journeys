import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { AGENT_TASKS, CALLER_DRAFT, CALLER_DRAFT_SAYS, PLACE_PARAM, doorPlaceSchema, type DoorPlace } from 'kehikot-module-protocol'

import { answer } from '../doors.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DRAFT_HOST, discard, draftOf, forgetDrafts, listenDraft, proposeFields, proposed, takeBackDraft } from '../drafts.ts'
import { stream } from '../doors.ts'
import { DRAFT_EVENT, DRAFT_EVENTS_PATH } from '../wire/draft.ts'
import { ID } from '../manifest.ts'
import { briefFor, shown, startFields, startSteps, type Open } from '../src/draft.ts'

/**
 * Preparing a step or an epic with an agent (protocol 2.126.0, Jalez/kehikko-journeys#74): the agent fills ONLY the draft
 * its conversation was started for, through `propose_fields`, as the host's record of the start says; nothing exists until
 * Start; each field shows what the agent wrote, and the person's own typing wins.
 */

const PROJECT = '/project'
const TOKEN = 'p'.repeat(32)
const PLACE = { token: TOKEN, projectId: 'project-aaaa', project: PROJECT, epic: null, parts: [], kehikko: null }
const place = (more: Record<string, unknown>): DoorPlace => doorPlaceSchema.parse({ ...PLACE, ...more })
const MINE = { module: ID, id: 'd-mine', epic: null }

let current: DoorPlace | null = null
const hadPlace = DRAFT_HOST.place
beforeEach(() => {
  forgetDrafts()
  current = place({ prepare: true, draft: MINE, conversation: 'conv-1' })
  DRAFT_HOST.place = async () => current
})
afterEach(() => {
  DRAFT_HOST.place = hadPlace
})
const query = () => new URLSearchParams({ [PLACE_PARAM]: TOKEN })

describe('propose_fields fills the caller’s own draft and no other', () => {
  test('it writes the fields it is given, each a change with a Take back', async () => {
    const said = await proposeFields(query(), { title: 'Wire the login', doneWhen: ['A person signs in'], refs: ['gh#12'] })
    expect(said.isError).toBeUndefined()
    expect(said.structuredContent?.draft).toBe('d-mine')
    expect(said.structuredContent?.changes.map((one) => one.takeBack?.op.startsWith('take_back_draft:'))).toEqual([true, true, true])
    expect(draftOf(PROJECT, 'd-mine')?.fields).toEqual({ title: 'Wire the login', doneWhen: ['A person signs in'], refs: ['gh#12'] })
  })
  test('a call naming another draft does nothing', async () => {
    const said = await proposeFields(query(), { draft: 'd-other', title: 'x' })
    expect(said).toMatchObject({ isError: true, content: [{ text: CALLER_DRAFT_SAYS.notYours('d-mine') }] })
    expect(draftOf(PROJECT, 'd-mine')).toBeNull()
    expect(draftOf(PROJECT, 'd-other')).toBeNull()
  })
  test('a conversation started for no draft, or for another module’s, or unknown, does nothing', async () => {
    for (const [at, why] of [
      [place({ prepare: true }), CALLER_DRAFT_SAYS.noDraft],
      [place({ prepare: true, draft: { ...MINE, module: 'kehikot.other' } }), CALLER_DRAFT_SAYS.noDraft],
      [null, CALLER_DRAFT_SAYS.noPlace],
    ] as const) {
      current = at
      expect(await proposeFields(query(), { title: 'x' })).toMatchObject({ isError: true, content: [{ text: why }] })
    }
    expect(draftOf(PROJECT, 'd-mine')).toBeNull()
  })
  test('nothing readable proposed is said, and nothing kept', async () => {
    expect((await proposeFields(query(), { title: '   ' })).isError).toBe(true)
    expect(draftOf(PROJECT, 'd-mine')).toBeNull()
    expect(proposed({ steps: [{ title: 'One', body: 'b' }, { body: 'no title' }], words: 'Keep it small.' }).fields).toEqual({ steps: [{ title: 'One', body: 'b' }], words: 'Keep it small.' })
  })
  test('Take back puts a field back to what it was before that change; a discarded draft is gone', async () => {
    await proposeFields(query(), { title: 'First' })
    const second = await proposeFields(query(), { title: 'Second' })
    const id = second.structuredContent!.changes[0]!.id
    expect(takeBackDraft(PROJECT, 'd-mine', id)).toMatchObject({ ok: true, draft: { fields: { title: 'First' } } })
    expect(takeBackDraft(PROJECT, 'd-mine', id).ok).toBe(false)
    expect(discard(PROJECT, 'd-mine')).toBe(true)
    expect(draftOf(PROJECT, 'd-mine')).toBeNull()
  })
})

describe('at the door', () => {
  test('propose_fields is listed only to a conversation preparing a draft of Journeys, read-only and marked caller-draft', async () => {
    const names = async () => ((await answer('POST', '/mcp', query(), { jsonrpc: '2.0', id: 1, method: 'tools/list' }, null))!.body as { result: { tools: { name: string; acts?: string; annotations?: { readOnlyHint?: boolean } }[] } }).result.tools
    const listed = (await names()).find((one) => one.name === 'propose_fields')
    expect(listed).toMatchObject({ acts: CALLER_DRAFT, annotations: { readOnlyHint: true } })
    current = place({})
    expect((await names()).some((one) => one.name === 'propose_fields')).toBe(false)
    current = place({ draft: { ...MINE, module: 'kehikot.other' } })
    expect((await names()).some((one) => one.name === 'propose_fields')).toBe(false)
  })
  test('a call goes through, and the page reads what it proposed', async () => {
    const reply = await answer('POST', '/mcp', query(), { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'propose_fields', arguments: { body: 'What it is.' } } }, null)
    expect((reply!.body as { result: { isError?: boolean } }).result.isError).toBeUndefined()
    expect(draftOf(PROJECT, 'd-mine')?.fields).toEqual({ body: 'What it is.' })
  })
})

describe('the draft on the page', () => {
  const open = (more: Partial<Open> = {}): Open => ({ id: 'd-mine', kind: 'step', epic: 'road', position: 3, forPart: null, typed: {}, agent: null, preparing: 'on', said: '', ...more })
  const agent = { fields: { title: 'From the agent', kind: 'review', needs: ['the API'], doneWhen: ['It is reviewed'] }, changes: [] }
  test('each field shows the person’s typing over the agent’s, and whose it is', () => {
    expect(shown(open({ agent }), 'title')).toEqual({ value: 'From the agent', by: 'agent', agent: 'From the agent' })
    expect(shown(open({ agent, typed: { title: 'Mine' } }), 'title')).toEqual({ value: 'Mine', by: 'person', agent: 'From the agent' })
    expect(shown(open(), 'refs')).toEqual({ value: [], by: 'none', agent: null })
  })
  test('Start makes it as written: the fields, the outcomes, the project’s kind by id, and needs as notes', () => {
    const KINDS = [{ id: 'development', name: 'Development' }, { id: 'review', name: 'Review' }]
    expect(startFields(open({ agent, typed: { body: 'b' } }), KINDS)).toEqual({ title: 'From the agent', body: 'b', refs: [], notes: ['Needs: the API'], doneWhen: [{ text: 'It is reviewed' }], kind: 'review' })
    /* By name, any case; one that is not a kind here is left out rather than made up. */
    expect(startFields(open({ typed: { title: 't', kind: 'DEVELOPMENT' } }), KINDS).kind).toBe('development')
    expect(startFields(open({ typed: { title: 't', kind: 'gardening' } }), KINDS)).not.toHaveProperty('kind')
    expect(briefFor(open(), 'Road', KINDS).brief).toContain('review (Review)')
    expect(startSteps(open({ kind: 'epic', agent: { fields: { steps: [{ title: 'A', body: '' }, { title: 'B', body: 'b' }], words: 'Small.' }, changes: [] } }))).toEqual([
      { title: 'A', body: '', refs: [], notes: ['For the epic’s manager: Small.'] },
      { title: 'B', body: 'b', refs: [], notes: [] },
    ])
  })
  test('the agent is told what the draft is, the one tool, and what the person wrote', () => {
    const { brief, title } = briefFor(open({ typed: { title: 'Login' } }), 'Road')
    expect(title).toBe('Prepare a step: Login')
    expect(brief).toContain('`propose_fields`')
    expect(brief).toContain('- title: Login')
    expect(brief).toContain('Nothing exists until then')
    void AGENT_TASKS
  })
})

describe('the page hears that its draft changed, and reads it only then (#548)', () => {
  test('told once as it connects, then once per proposal, Take back and discard; never for a call that did nothing', async () => {
    const heard: (string | undefined)[] = []
    const stop = listenDraft(PROJECT, 'd-mine', (_event, name) => heard.push(name))
    expect(heard).toEqual([DRAFT_EVENT])
    const said = await proposeFields(query(), { title: 'Wire the login' })
    expect(heard).toHaveLength(2)
    await proposeFields(query(), { draft: 'd-other', title: 'x' })
    await proposeFields(query(), {})
    expect(heard).toHaveLength(2)
    expect(takeBackDraft(PROJECT, 'd-mine', said.structuredContent!.changes[0]!.takeBack!.op.slice('take_back_draft:'.length)).ok).toBe(true)
    expect(heard).toHaveLength(3)
    expect(discard(PROJECT, 'd-mine')).toBe(true)
    expect(discard(PROJECT, 'd-mine')).toBe(false)
    expect(heard).toEqual([DRAFT_EVENT, DRAFT_EVENT, DRAFT_EVENT, DRAFT_EVENT])
    stop()
    await proposeFields(query(), { title: 'Again' })
    expect(heard).toHaveLength(4)
  })
  test('another draft’s change is not told to this one', async () => {
    const heard: unknown[] = []
    const stop = listenDraft(PROJECT, 'd-else', (event) => heard.push(event))
    await proposeFields(query(), { title: 'Wire the login' })
    expect(heard).toHaveLength(1)
    stop()
  })
  test('the stream door names the draft as /api/draft does, and refuses one it cannot read', () => {
    const emitted: unknown[] = []
    const opened = stream('GET', DRAFT_EVENTS_PATH, new URLSearchParams({ project: PROJECT, id: 'd-mine' }), (event) => emitted.push(event))
    expect(opened && 'close' in opened).toBe(true)
    expect(emitted).toHaveLength(1)
    if (opened && 'close' in opened) opened.close()
    const refused = stream('GET', DRAFT_EVENTS_PATH, new URLSearchParams({ project: PROJECT, id: '../x' }), () => {})
    expect(refused && 'reply' in refused).toBe(true)
  })
  test('the page follows the stream while an agent prepares, and reads on no clock', () => {
    const view = readFileSync(join(import.meta.dir, '..', 'src', 'view', 'draft.tsx'), 'utf8')
    expect(view).not.toContain('setInterval')
    expect(view).toContain('followProposed(id)')
  })
})
