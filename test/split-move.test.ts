import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { answer } from '../doors.ts'
import { ASK } from '../project.ts'
import { knowTree, type TreeAt } from '../spaces.ts'
import { held, journeyIn } from '../store.ts'

/**
 * A project kept the flat way, one journey per epic, moved to the tree of spaces (Jalez/kehikko#612): the epic's one
 * journey is split, each sub-space's steps and the steps under them into that sub-space's own journey at any depth,
 * one step per sub-space in each journey above, in the tree's order. Shaped like the project the issue is about: an
 * epic with 8 parts and 90 steps, 74 of them under a part's step, a space `catalog` inside the epic `catalog`.
 */

const home = mkdtempSync(join(tmpdir(), 'kehikko-journeys-split-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))

/* The epic's tree: Tools with eight sub-spaces in its chain's order, and a space with the epic's own id inside it. */
const SUBS = ['hosted-binaries', 'mcp-launch-checks', 'support-tickets', 'background-tasks', 'registry', 'signing', 'telemetry', 'docs']
const node = (id: string, name: string, children: TreeAt['tree'][number][] = []) => ({ id, name, children })
const TREE: TreeAt['tree'] = [
  node('catalog', 'Tool & skill catalog', [
    node('tools', 'Tools', SUBS.map((id) => node(id, id.replace(/-/g, ' ')))),
    node('catalog', 'Inner catalog'),
  ]),
]
const SPACES = [['catalog'], ['catalog', 'tools'], ...SUBS.map((id) => ['catalog', 'tools', id]), ['catalog', 'catalog']]

const step = (title: string, over: Record<string, unknown> = {}) => ({ title, body: '', refs: [], notes: [], ...over })
/** Under each part with a step, how many steps are in no part and hang off it. */
const UNDER: Record<string, number> = { 'hosted-binaries': 20, 'mcp-launch-checks': 13, 'support-tickets': 7, 'background-tasks': 7, registry: 7, signing: 7, telemetry: 7, tools: 6 }

/** The epic's one journey: Tools first, then 7 of its 8 sub-spaces as parts (backwards, so the tree's order must win), 74 steps under them, 6 loose, 2 under the inner catalog. */
function epicJourney(): Record<string, unknown> {
  const steps: Record<string, unknown>[] = [step('Tools', { part: 'tools', marked: { at: '2026-12-01T00:00:00.000Z' } })]
  for (const id of SUBS.slice(0, 7).reverse()) steps.push(step(`Part ${id}`, { part: id, under: 'tools', after: id === 'signing' ? ['registry'] : undefined }))
  for (const [part, count] of Object.entries(UNDER)) for (let i = 1; i <= count; i += 1) steps.push(step(`${part} ${i}`, { under: part }))
  steps.find((one) => one.title === 'hosted-binaries 2')!.after = ['mcp-launch-checks']
  for (let i = 1; i <= 6; i += 1) steps.push(step(`Loose ${i}`))
  for (let i = 1; i <= 2; i += 1) steps.push(step(`Inner ${i}`, { under: 'catalog' }))
  return { slug: 'catalog', title: 'Tool & skill catalog', repo: 'o/r', lede: 'All the tools.', steps }
}

function flatProject(name: string): { dir: string; flat: string; old: string } {
  const dir = join(home, name)
  const folder = join(dir, '.kehikot', 'journeys')
  mkdirSync(folder, { recursive: true })
  const document = {
    version: 1,
    journeys: {
      catalog: epicJourney(),
      /* An empty shell whose epic is in no space: left in the flat file, untouched. */
      'mcp-binaries': { slug: 'mcp-binaries', title: 'MCP binaries', steps: [] },
    },
  }
  const flat = join(folder, 'journeys.json')
  writeFileSync(flat, `${JSON.stringify(document, null, 2)}\n`)
  return { dir, flat, old: readFileSync(flat, 'utf8') }
}

/** What the host does to move a project to the tree: Root's switch and a folder for each space. */
function onTree(dir: string, spaces = SPACES): void {
  mkdirSync(join(dir, '.kehikot', 'modules', 'host'), { recursive: true })
  writeFileSync(join(dir, '.kehikot', 'modules', 'host', 'space.json'), '{}')
  for (const ids of spaces) mkdirSync(join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id])), { recursive: true })
}

const fileOf = (dir: string, ids: string[]) => join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id]), 'modules', 'journeys', 'journeys.json')
type Steps = { title: string; part?: string; under?: string; after?: string[]; marked?: unknown }[]
const stepsAt = (dir: string, ids: string[]): Steps => (JSON.parse(readFileSync(fileOf(dir, ids), 'utf8')) as { journeys: Record<string, { steps: Steps }> }).journeys[ids.at(-1)!]!.steps

/** Every file under a folder with its bytes and when it was written. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (at: string): void => {
    for (const name of readdirSync(at).sort()) {
      const full = join(at, name)
      if (statSync(full).isDirectory()) walk(full)
      else out[full] = `${statSync(full).mtimeMs} ${readFileSync(full, 'utf8')}`
    }
  }
  walk(dir)
  return out
}

describe('the move to the tree splits an epic’s journey into its spaces’ journeys', () => {
  test('each sub-space’s steps and the steps under them go to its own journey, at every depth; nothing is lost', () => {
    const { dir } = flatProject('split')
    onTree(dir)
    knowTree(dir, { tree: TREE, holds: [] })
    const store = held(dir)
    expect(store.trouble).toBeNull()

    /* The epic: one step per sub-space in the tree's order (the inner catalog had none, so it is named after it), then its loose steps. */
    const epic = stepsAt(dir, ['catalog'])
    expect(epic.map((one) => one.part ?? one.title)).toEqual(['tools', 'catalog', 'Loose 1', 'Loose 2', 'Loose 3', 'Loose 4', 'Loose 5', 'Loose 6'])
    expect(epic[1]!.title).toBe('Inner catalog')
    expect(epic[0]!.marked).toEqual({ at: '2026-12-01T00:00:00.000Z' })
    expect(journeyIn(store, 'catalog')).toMatchObject({ title: 'Tool & skill catalog', lede: 'All the tools.', repo: 'o/r' })

    /* Tools: its eight sub-spaces in the chain's order (docs had no step), then the steps under Tools itself. */
    const tools = stepsAt(dir, ['catalog', 'tools'])
    expect(tools.slice(0, 8).map((one) => one.part)).toEqual(SUBS)
    expect(tools[7]!.title).toBe('docs')
    expect(tools.slice(8).map((one) => one.title)).toEqual(['tools 1', 'tools 2', 'tools 3', 'tools 4', 'tools 5', 'tools 6'])
    /* `under` the space a journey is of says nothing there; an `after` between two of its steps is kept, one to another journey dropped. */
    expect(tools.every((one) => one.under === undefined)).toBe(true)
    expect(tools.find((one) => one.part === 'signing')!.after).toEqual(['registry'])
    expect(journeyIn(store, 'catalog/tools')).toMatchObject({ slug: 'catalog/tools', title: 'Tools', repo: 'o/r' })

    /* Each part's own journey, three deep: the steps that hung off it, in their order. */
    for (const [part, count] of Object.entries(UNDER)) {
      if (part === 'tools') continue
      const own = stepsAt(dir, ['catalog', 'tools', part])
      expect(own.map((one) => one.title)).toEqual(Array.from({ length: count }, (_, i) => `${part} ${i + 1}`))
      expect(own.every((one) => one.under === undefined && one.after === undefined)).toBe(true)
    }
    expect(stepsAt(dir, ['catalog', 'tools', 'hosted-binaries'])).toHaveLength(20)
    expect(stepsAt(dir, ['catalog', 'tools', 'mcp-launch-checks'])).toHaveLength(13)
    /* The space with the epic's id inside the epic is a space like any other. */
    expect(stepsAt(dir, ['catalog', 'catalog']).map((one) => one.title)).toEqual(['Inner 1', 'Inner 2'])
    /* A sub-space with no steps and none under it has no journey. */
    expect(existsSync(fileOf(dir, ['catalog', 'tools', 'docs']))).toBe(false)

    /* Every one of the 90 steps is in exactly one journey; the only ones added are the two named after their spaces. */
    const keys = Object.keys(store.journeys).sort()
    expect(keys).toEqual(['catalog', 'catalog/catalog', 'catalog/tools', ...SUBS.slice(0, 7).map((id) => `catalog/tools/${id}`)].sort())
    const titles = keys.flatMap((key) => journeyIn(store, key)!.steps.map((one) => one.title))
    expect(titles).toHaveLength(92)
    expect(new Set(titles).size).toBe(92)
  })

  test('the empty shell whose epic is in no space stays in the flat file, which is kept as it was', () => {
    const { dir, flat, old } = flatProject('shell')
    onTree(dir)
    knowTree(dir, { tree: TREE, holds: [] })
    const store = held(dir)
    expect(Object.keys(store.journeys)).not.toContain('mcp-binaries')
    expect(readFileSync(flat, 'utf8')).toBe(old)
    expect(existsSync(join(dir, '.kehikot', 'spaces', 'mcp-binaries'))).toBe(false)
  })

  test('it happens once: a second read writes nothing', () => {
    const { dir } = flatProject('once')
    onTree(dir)
    knowTree(dir, { tree: TREE, holds: [] })
    held(dir)
    const after = snapshot(join(dir, '.kehikot'))
    expect(held(dir).trouble).toBeNull()
    expect(snapshot(join(dir, '.kehikot'))).toEqual(after)
  })

  test('a space with no folder refuses the whole move: nothing is written and the flat file is read as before', () => {
    const { dir, flat, old } = flatProject('torn')
    onTree(dir, SPACES.filter((ids) => ids.at(-1) !== 'signing'))
    knowTree(dir, { tree: TREE, holds: [] })
    expect(held(dir).trouble).toContain('signing')
    for (const ids of SPACES) expect(existsSync(fileOf(dir, ids))).toBe(false)
    expect(existsSync(join(dir, '.kehikot', 'modules', 'journeys', 'moved.json'))).toBe(false)
    expect(readFileSync(flat, 'utf8')).toBe(old)
  })
})

describe('before the move', () => {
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
  const tool = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, null)
    return (reply!.body as { result: { content: { text: string }[] } }).result.content.map((one) => one.text).join('\n')
  }

  test('an epic named by its id is the top-level space, even where a space inside it has the same id', async () => {
    const { dir } = flatProject('slug')
    knowTree(dir, null)
    const said = await tool('set_step', { project: dir, space: 'catalog', title: 'One more', body: 'Do it' })
    expect(said).not.toContain('names 2 spaces')
    expect(said).toContain('Set step')
    expect(journeyIn(held(dir), 'catalog')!.steps.at(-1)!.title).toBe('One more')
  })

  test('a deeper space is refused with what will happen, when, and how to make it happen now', async () => {
    const { dir } = flatProject('refusal')
    knowTree(dir, null)
    const said = await tool('create_journey', { project: dir, space: 'catalog/tools' })
    expect(said).toContain('one journey per epic')
    expect(said).toContain('its epic\'s journey is "catalog"')
    expect(said).toContain('when it starts or the project is added')
    expect(said).toContain('“Move it”')
    expect(said).toContain('move_to_tree')
    expect(said).toContain('splits each epic’s journey')
  })
})
