import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { mailbox, resetServerStanding } from 'kehikot-module-protocol/client'

import { answer } from '../doors.ts'
import { ASK } from '../project.ts'
import { knowTree } from '../spaces.ts'
import { App } from '../src/app.tsx'
import { NOT_MOVED_SAID, STILL_FLAT_FOR_AGENTS, STILL_FLAT_SAID } from '../src/flat.ts'
import { NoJourneys } from '../src/view/nowhere.tsx'
import { PROJECT, settle, started, store, stubHost, type Wire } from './host.ts'

/**
 * Jalez/kehikko#684: a project still in the old flat layout keeps its journeys by top-level space, so a space below
 * one has no journey of its own until Kehikot moves the project into the tree. "No journey yet" was untrue there; the
 * door and the page say the project has not moved, what moves it, and nothing else changes on the tree.
 */

const home = mkdtempSync(join(tmpdir(), 'kehikko-journeys-flat-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))

/** A host that vouches for every project and says an empty tree. */
const resolving = ASK.options
let wire: Wire
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
beforeAll(async () => {
  wire = await started()
  ASK.options = {
    env: { KEHIKOT_ORIGINS: 'http://127.0.0.1:1' },
    fetch: (async (_url: string, init?: { body?: string }) => {
      const asked = (init?.body ? JSON.parse(init.body) : {}) as { method?: string }
      const body = asked.method === 'spaces.tree' ? { ok: true, data: { tree: [], holds: [] } } : { ok: true, project: true, id: 'proj-flat1234' }
      return new Response(JSON.stringify(body), { status: 200 })
    }) as unknown as typeof fetch,
  }
})
afterAll(() => {
  ASK.options = resolving
})
afterEach(() => {
  cleanup()
  mailbox.forget?.()
  document.body.innerHTML = ''
  store.reset()
  resetServerStanding()
})

/** A project in the old flat layout: a `.kehikot` with no Root record of the tree. */
function flat(name: string): string {
  const dir = join(home, name)
  mkdirSync(join(dir, '.kehikot', 'host'), { recursive: true })
  return dir
}

/** The same project after Kehikot moved it: Root's record of the tree is there. */
function moved(name: string): string {
  const dir = flat(name)
  mkdirSync(join(dir, '.kehikot', 'modules', 'host'), { recursive: true })
  writeFileSync(join(dir, '.kehikot', 'modules', 'host', 'space.json'), '{}')
  return dir
}

const tool = async (name: string, args: Record<string, unknown>): Promise<string> => {
  const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, null)
  return (reply!.body as { result: { content: { text: string }[] } }).result.content.map((one) => one.text).join('\n')
}

describe('the door says a project has not moved', () => {
  test('list_journeys and get_journey in a flat project say why there is no journey, and what moves it', async () => {
    const dir = flat('door-flat')
    knowTree(dir, null)
    const listed = await tool('list_journeys', { project: dir })
    expect(listed).toContain('No journeys in')
    expect(listed).toContain(STILL_FLAT_FOR_AGENTS)
    expect(listed).toContain('move_to_tree')
    const got = await tool('get_journey', { project: dir, slug: 'auth' })
    expect(got).toContain('no journey "auth"')
    expect(got).toContain(STILL_FLAT_FOR_AGENTS)
  })

  test('on the tree the same answers say nothing of it', async () => {
    const dir = moved('door-tree')
    knowTree(dir, null)
    const listed = await tool('list_journeys', { project: dir })
    expect(listed).toContain('No journeys in')
    expect(listed).not.toContain(STILL_FLAT_SAID)
    const got = await tool('get_journey', { project: dir, slug: 'auth' })
    expect(got).toContain('no journey "auth"')
    expect(got).not.toContain(STILL_FLAT_SAID)
  })

  test('the page’s reads say onTree, false while the project is flat', async () => {
    for (const [dir, onTree] of [[flat('api-flat'), false], [moved('api-tree'), true]] as const) {
      knowTree(dir, null)
      const index = await answer('GET', '/api/journeys', new URLSearchParams({ project: dir }), null, null)
      expect((index!.body as { onTree: boolean }).onTree).toBe(onTree)
      const subtree = await answer('GET', '/api/subtree', new URLSearchParams({ project: dir, space: '' }), null, null)
      expect(subtree!.body).toMatchObject({ ok: true, onTree })
    }
  })
})

describe('the page says a project has not moved', () => {
  test('NoJourneys says the flat layout instead of "none yet", and "none yet" on the tree', () => {
    render(<NoJourneys from={null} onTree={false} />)
    expect(document.querySelector('[data-still-flat]')?.textContent).toBe(STILL_FLAT_SAID)
    expect(document.body.textContent).not.toContain('genuinely has none yet')
    cleanup()
    render(<NoJourneys from={null} />)
    expect(document.querySelector('[data-still-flat]')).toBeNull()
    expect(document.body.textContent).toContain('genuinely has none yet')
  })

  test('the spaces under Root in a flat project: a space with no journey says it has not moved, the reason said once', async () => {
    store.onTree = false
    store.bare = [{ slug: 'later', title: 'Later' }, { slug: 'other', title: 'Other' }]
    const host = stubHost()
    host.greet([], { projectPath: `${PROJECT}-flat`, epic: null, scope: 'project' })
    await settle()
    await settle()
    render(<App />)
    await settle()
    expect(wire.getSnapshot().onTree).toBe(false)
    expect(document.querySelectorAll('[data-everything] [data-still-flat]')).toHaveLength(1)
    expect(document.querySelector('[data-everything] [data-still-flat]')?.textContent).toBe(STILL_FLAT_SAID)
    expect(document.querySelector('[data-everything] article[data-space="later"]')?.textContent).toContain(NOT_MOVED_SAID)
    expect(document.querySelector('[data-everything]')?.textContent).not.toContain('No journey yet.')
  })

  test('on the tree the same spaces say "No journey yet." and nothing of a move', async () => {
    store.bare = [{ slug: 'later', title: 'Later' }]
    const host = stubHost()
    host.greet([], { projectPath: `${PROJECT}-tree`, epic: null, scope: 'project' })
    await settle()
    await settle()
    render(<App />)
    await settle()
    expect(wire.getSnapshot().onTree).toBe(true)
    expect(document.querySelector('[data-still-flat]')).toBeNull()
    expect(document.querySelector('[data-everything] article[data-space="later"]')?.textContent).toContain('No journey yet.')
  })
})
