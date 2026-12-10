import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PLACE_PARAM, PLACE_TOKEN_ARG, doorPlaceSchema } from 'kehikot-module-protocol'

import { answer } from '../doors.ts'
import { DRAFT_HOST } from '../drafts.ts'
import { ASK } from '../project.ts'
import { knowTree } from '../spaces.ts'

/**
 * The doors on the tree of spaces: every tool about a journey takes the shared `space` argument, at any depth,
 * Root included, the door asking the host for the tree itself. Root, depth 1 and depth 3, with one rule.
 */

const home = mkdtempSync(join(tmpdir(), 'kehikko-journeys-tree-doors-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))

const node = (id: string, name: string, children: unknown[] = []) => ({ id, name, kehikko: null, children })
const TREE = [node('auth', 'Auth', [node('login', 'Login', [node('forms', 'Forms', [node('reset', 'Reset')])])])]
const SPACES = [['auth'], ['auth', 'login'], ['auth', 'login', 'forms'], ['auth', 'login', 'forms', 'reset']]

/** A host that vouches for every project and answers `spaces.tree` with `TREE`. */
const resolving = ASK.options
beforeAll(() => {
  ASK.options = {
    env: { KEHIKOT_ORIGINS: 'http://127.0.0.1:1' },
    fetch: (async (_url: string, init?: { body?: string }) => {
      const asked = (init?.body ? JSON.parse(init.body) : {}) as { method?: string }
      const body = asked.method === 'spaces.tree' ? { ok: true, data: { tree: TREE, holds: [] } } : { ok: true, project: true, id: 'proj-1234abcd' }
      return new Response(JSON.stringify(body), { status: 200 })
    }) as unknown as typeof fetch,
  }
})
afterAll(() => {
  ASK.options = resolving
})

function onTree(name: string): string {
  const dir = join(home, name)
  mkdirSync(join(dir, '.kehikot', 'modules', 'host'), { recursive: true })
  writeFileSync(join(dir, '.kehikot', 'modules', 'host', 'space.json'), '{}')
  for (const ids of SPACES) mkdirSync(join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id])), { recursive: true })
  return dir
}

const TOKEN = 'k'.repeat(43)

const tool = async (name: string, args: Record<string, unknown>, query = new URLSearchParams()): Promise<string> => {
  const reply = await answer('POST', '/mcp', query, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, null)
  return (reply!.body as { result: { content: { text: string }[] } }).result.content.map((one) => one.text).join('\n')
}

describe('a tool about a journey takes `space`', () => {
  test('tools/list advertises space on every journey tool, and slug is no longer required', async () => {
    const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)
    const tools = (reply!.body as { result: { tools: { name: string; inputSchema: { properties: Record<string, unknown>; required?: string[] } }[] } }).result.tools
    for (const name of ['get_journey', 'create_journey', 'set_step', 'list_journeys', 'start_step']) {
      const one = tools.find((t) => t.name === name)!
      expect(Object.keys(one.inputSchema.properties)).toContain('space')
      expect(one.inputSchema.required ?? []).not.toContain('slug')
    }
  })

  test('Root, depth 1 and depth 3 are made, written and read by space, each in its own folder', async () => {
    const dir = onTree('by-space')
    knowTree(dir, null)
    for (const space of [[], 'auth', ['auth', 'login', 'forms']]) {
      expect(await tool('create_journey', { project: dir, space })).not.toContain('nothing was written')
      expect(await tool('set_step', { project: dir, space, title: 'One step', body: 'Do it' })).toContain('Set step')
    }
    expect(existsSync(join(dir, '.kehikot', 'modules', 'journeys', 'journeys.json'))).toBe(true)
    expect(existsSync(join(dir, '.kehikot', 'spaces', 'auth', 'modules', 'journeys', 'journeys.json'))).toBe(true)
    const deep = join(dir, '.kehikot', 'spaces', 'auth', 'spaces', 'login', 'spaces', 'forms', 'modules', 'journeys', 'journeys.json')
    expect(JSON.parse(readFileSync(deep, 'utf8')).journeys.forms.steps[0].title).toBe('One step')
    expect(await tool('get_journey', { project: dir, space: 'auth/login/forms' })).toContain('One step')
    /* `/` is Root; the older `slug` still names a journey by its key. */
    expect(await tool('get_journey', { project: dir, space: '/' })).toContain('Root')
    expect(await tool('get_journey', { project: dir, slug: 'auth' })).toContain('Auth')
  })

  test('list_journeys gives a space’s own journey and its subtree’s, nested; Root gives all', async () => {
    const dir = onTree('listing')
    knowTree(dir, null)
    for (const space of [[], 'auth', 'auth/login/forms']) await tool('create_journey', { project: dir, space })
    const all = (await tool('list_journeys', { project: dir, space: [] })).split('\n')
    expect(all.map((line) => line.split('\t')[0])).toEqual(['/', '  auth', '      auth/login/forms'])
    const under = (await tool('list_journeys', { project: dir, space: 'auth' })).split('\n')
    expect(under.map((line) => line.split('\t')[0])).toEqual(['auth', '    auth/login/forms'])
    expect((await tool('list_journeys', { project: dir, space: 'auth/login/forms/reset' }))).toContain('No journeys')
  })

  test('the page reads a space’s subtree nested like the tree: Root, depth 1 and depth 3 alike', async () => {
    const dir = onTree('subtree')
    knowTree(dir, null)
    for (const space of [[], 'auth', 'auth/login/forms']) await tool('create_journey', { project: dir, space })
    type Seen = { ids: string[]; journey: { title: string } | null; children: Seen[] }
    const read = async (space: string): Promise<Seen> => {
      const reply = await answer('GET', '/api/subtree', new URLSearchParams({ project: dir, space }), null, null)
      return (reply!.body as { subtree: Seen }).subtree
    }
    const said = (one: Seen, depth = 0): string[] => [`${depth}:${one.ids.join('/') || '/'}:${one.journey?.title ?? '-'}`, ...one.children.flatMap((child) => said(child, depth + 1))]
    expect(said(await read(''))).toEqual(['0:/:Root', '1:auth:Auth', '2:auth/login:-', '3:auth/login/forms:Forms', '4:auth/login/forms/reset:-'])
    expect(said(await read('auth'))).toEqual(['0:auth:Auth', '1:auth/login:-', '2:auth/login/forms:Forms', '3:auth/login/forms/reset:-'])
    expect(said(await read('auth/login/forms'))).toEqual(['0:auth/login/forms:Forms', '1:auth/login/forms/reset:-'])
  })

  /* Jalez/kehikko#722: `space` left out is the calling conversation's own space, never a journey called "". */
  test('space left out reads the conversation’s own space, from the door’s URL or from placeToken', async () => {
    const dir = onTree('own-space')
    knowTree(dir, null)
    for (const space of [[], 'auth', 'auth/login/forms']) await tool('create_journey', { project: dir, space })
    await tool('set_step', { project: dir, space: 'auth/login/forms', title: 'Forms remember', body: 'Do it' })
    const had = DRAFT_HOST.place
    const asked: (string | null)[] = []
    const at = (ids: string[]) => doorPlaceSchema.parse({ token: TOKEN, projectId: 'proj-1234abcd', project: dir, epic: ids[0] ?? null, parts: [], kehikko: null, space: ids.map((id) => ({ id, name: id })) })
    let current = at(['auth', 'login', 'forms'])
    DRAFT_HOST.place = async (query) => {
      asked.push(query.get(PLACE_PARAM))
      return current
    }
    try {
      expect(await tool('get_journey', { project: dir }, new URLSearchParams({ [PLACE_PARAM]: TOKEN }))).toContain('Forms remember')
      /* A conversation placed after it started passes its key as an argument. */
      expect(await tool('get_journey', { project: dir, [PLACE_TOKEN_ARG]: TOKEN })).toContain('Forms remember')
      expect(asked).toEqual([TOKEN, TOKEN])
      current = at(['auth'])
      const read = await tool('get_journey', { project: dir, [PLACE_TOKEN_ARG]: TOKEN })
      expect(read).toContain('Auth')
      expect(read).not.toContain('Forms remember')
      /* A place that is Root is Root. */
      current = at([])
      expect(await tool('get_journey', { project: dir, [PLACE_TOKEN_ARG]: TOKEN })).toContain('Root')
    } finally {
      DRAFT_HOST.place = had
    }
  })

  test('space left out with no place known is refused in words, not read as a journey called ""', async () => {
    const dir = onTree('unplaced')
    knowTree(dir, null)
    for (const space of ['auth']) await tool('create_journey', { project: dir, space })
    const said = await tool('get_journey', { project: dir })
    expect(said).toContain('Which space?')
    expect(said).toContain(PLACE_TOKEN_ARG)
    expect(said).not.toContain('No journey ""')
    /* Nothing is written where the conversation's space is not known. */
    expect(await tool('set_step', { project: dir, title: 'Lost', body: 'Nowhere' })).toContain('Nothing was done')
    expect(existsSync(join(dir, '.kehikot', 'modules', 'journeys', 'journeys.json'))).toBe(false)
    /* A list still falls to Root, which holds every journey. */
    expect(await tool('list_journeys', { project: dir })).toContain('auth')
  })

  /* Jalez/kehikko#734: no tool falls back to Root when the conversation's place is not known — create_journey made a stray Root journey. */
  test('every tool about one journey refuses with no space and no place, and none writes Root', async () => {
    const dir = onTree('unplaced-every')
    knowTree(dir, null)
    const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)
    const tools = (reply!.body as { result: { tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[] } }).result.tools
    const spaced = tools.filter((one) => Object.hasOwn(one.inputSchema.properties, 'space') && one.name !== 'list_journeys').map((one) => one.name)
    expect(spaced).toContain('create_journey')
    expect(spaced.length).toBeGreaterThanOrEqual(20)
    for (const name of spaced) {
      const said = await tool(name, { project: dir, title: 'Lost', body: 'Nowhere', step: 'x', position: 1 })
      expect(`${name}: ${said}`).toContain('Which space?')
    }
    expect(existsSync(join(dir, '.kehikot', 'modules', 'journeys', 'journeys.json'))).toBe(false)
  })

  test('create_journey with no space from a placed conversation begins the journey of that space, and take_back removes it while untouched', async () => {
    const dir = onTree('own-space-create')
    knowTree(dir, null)
    const had = DRAFT_HOST.place
    DRAFT_HOST.place = async () =>
      doorPlaceSchema.parse({ token: TOKEN, projectId: 'proj-1234abcd', project: dir, epic: 'auth', parts: [], kehikko: null, space: ['auth', 'login', 'forms'].map((id) => ({ id, name: id })) })
    try {
      const said = await tool('create_journey', { project: dir, [PLACE_TOKEN_ARG]: TOKEN })
      const deep = join(dir, '.kehikot', 'spaces', 'auth', 'spaces', 'login', 'spaces', 'forms', 'modules', 'journeys', 'journeys.json')
      expect(JSON.parse(readFileSync(deep, 'utf8')).journeys.forms.title).toBe('Forms')
      expect(existsSync(join(dir, '.kehikot', 'modules', 'journeys', 'journeys.json'))).toBe(false)
      /* Begun by mistake, it is taken back by the change the answer names. */
      const change = /The change is ([0-9a-f]+)/.exec(said)?.[1] ?? ''
      expect(change).not.toBe('')
      expect(await tool('take_back', { project: dir, change })).toContain('Took back: the journey of auth/login/forms')
      expect(JSON.parse(readFileSync(deep, 'utf8')).journeys.forms).toBeUndefined()
      /* Once something has happened in it, it is the person's: take_back refuses and it stays. */
      const again = /The change is ([0-9a-f]+)/.exec(await tool('create_journey', { project: dir, [PLACE_TOKEN_ARG]: TOKEN }))?.[1] ?? ''
      await tool('set_step', { project: dir, [PLACE_TOKEN_ARG]: TOKEN, title: 'Forms remember', body: 'Do it' })
      expect(await tool('take_back', { project: dir, change: again })).toContain('it is the person’s now')
      expect(JSON.parse(readFileSync(deep, 'utf8')).journeys.forms.steps[0].title).toBe('Forms remember')
    } finally {
      DRAFT_HOST.place = had
    }
  })

  test('a space not in the tree is refused in words, and nothing is written', async () => {
    const dir = onTree('refused')
    knowTree(dir, null)
    expect(await tool('create_journey', { project: dir, space: 'auth/nowhere' })).toContain('Nothing was done')
    expect(existsSync(join(dir, '.kehikot', 'spaces', 'auth', 'spaces', 'nowhere'))).toBe(false)
  })
})

/* Jalez/kehikko#730: a sub-space the host's tree holds exists, at any depth, and an agent's first write to one begins its journey. */
describe('the first journey of a space the host’s tree holds', () => {
  const file = (dir: string, ids: string[]) => join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id]), 'modules', 'journeys', 'journeys.json')

  test('create_journey on a sub-space, at depth 2 and 4, says it began the space’s journey, not an orphan no canvas shows', async () => {
    const dir = onTree('begin-sub-space')
    knowTree(dir, null)
    for (const [space, name] of [['auth/login', 'Login'], ['auth/login/forms/reset', 'Reset']] as const) {
      const said = await tool('create_journey', { project: dir, space })
      expect(said).toContain(`Began the journey of the space ${space}, which the host’s tree of spaces holds, as “${name}”`)
      expect(said).toContain('A canvas on that space shows it')
      expect(said).not.toContain('no host holds an epic')
      expect(said).not.toContain('No canvas will point at it')
      expect(existsSync(file(dir, space.split('/')))).toBe(true)
    }
  })

  test('set_journey on a space with no journey yet begins it and writes the prose; a space that does not exist is refused', async () => {
    const dir = onTree('set-first')
    knowTree(dir, null)
    const said = await tool('set_journey', { project: dir, space: 'auth/login/forms/reset', lede: 'Reset works from the link.' })
    expect(said).toContain('Began the journey of the space auth/login/forms/reset')
    expect(said).toContain('Set `lede` of auth/login/forms/reset')
    const stored = JSON.parse(readFileSync(file(dir, ['auth', 'login', 'forms', 'reset']), 'utf8')).journeys.reset
    expect(stored).toMatchObject({ title: 'Reset', lede: 'Reset works from the link.' })
    /* The second write is an ordinary one: nothing is begun again. */
    const again = await tool('set_journey', { project: dir, space: 'auth/login/forms/reset', callout: 'Half done.' })
    expect(again).not.toContain('Began')
    expect(again).toContain('Set `callout`')
    /* A space the tree does not hold is refused, and no folder is made for it. */
    expect(await tool('set_journey', { project: dir, space: 'auth/nowhere', lede: 'x' })).toContain('Nothing was done')
    expect(existsSync(join(dir, '.kehikot', 'spaces', 'auth', 'spaces', 'nowhere'))).toBe(false)
  })

  test('a journey set_journey began is taken back by the change it names, while nothing more has happened in it', async () => {
    const dir = onTree('set-first-back')
    knowTree(dir, null)
    const said = await tool('set_journey', { project: dir, space: 'auth/login', lede: 'Wrong place.' })
    const change = /The change is ([0-9a-f]+)/.exec(said)?.[1] ?? ''
    expect(change).not.toBe('')
    expect(await tool('take_back', { project: dir, change })).toContain('Took back: the journey of auth/login')
    expect(JSON.parse(readFileSync(file(dir, ['auth', 'login']), 'utf8')).journeys.login).toBeUndefined()
    /* Written in again since, it stays. */
    const kept = /The change is ([0-9a-f]+)/.exec(await tool('set_journey', { project: dir, space: 'auth/login', lede: 'Right place.' }))?.[1] ?? ''
    await tool('set_journey', { project: dir, space: 'auth/login', callout: 'Somebody wrote here.' })
    expect(await tool('take_back', { project: dir, change: kept })).toContain('it is the person’s now')
    expect(JSON.parse(readFileSync(file(dir, ['auth', 'login']), 'utf8')).journeys.login.callout).toBe('Somebody wrote here.')
  })

  test('in a project kept the flat way, set_journey still refuses a journey no host epic stands behind', async () => {
    const dir = join(home, 'flat-ghost')
    mkdirSync(dir, { recursive: true })
    knowTree(dir, null)
    const said = await tool('set_journey', { project: dir, slug: 'ghost', lede: 'x' })
    expect(said).toContain('no journey "ghost" here, and no space or epic of that name')
    expect(existsSync(join(dir, '.kehikot', 'modules', 'journeys', 'journeys.json'))).toBe(false)
    expect(existsSync(join(dir, '.kehikot', 'journeys', 'journeys.json'))).toBe(false)
  })
})
