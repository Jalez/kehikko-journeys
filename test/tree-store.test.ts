import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createJourney, held, journeyIn, journeySchema, writeJourney, type Journey } from '../store.ts'
import { isJourneyKey, knowTree, type TreeAt } from '../spaces.ts'
import { answerAt } from '../doors.ts'

/**
 * The journeys on the tree of spaces: one journey per space, at any depth, Root included, each in its own space's
 * folder; a space's step that is a child space keeps what is its own in the child's folder; the flat file moves in
 * once and is kept. Every case runs at Root, depth 1 and depth 3, with no branch for any of them.
 */

const home = mkdtempSync(join(tmpdir(), 'kehikko-journeys-tree-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))

const tree: TreeAt['tree'] = [
  {
    id: 'auth',
    name: 'Auth',
    children: [
      { id: 'login', name: 'Login', children: [{ id: 'forms', name: 'Forms', children: [{ id: 'reset', name: 'Reset', children: [] }] }] },
      { id: 'billing', name: 'Billing', children: [] },
    ],
  },
]
const SPACES = [['auth'], ['auth', 'login'], ['auth', 'login', 'forms'], ['auth', 'login', 'forms', 'reset'], ['auth', 'billing']]

function project(name: string): string {
  const dir = join(home, name)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** What the host does to move a project to the tree: Root's switch and a folder for each space. */
function onTree(dir: string): string {
  mkdirSync(join(dir, '.kehikot', 'modules', 'host'), { recursive: true })
  writeFileSync(join(dir, '.kehikot', 'modules', 'host', 'space.json'), '{}')
  for (const ids of SPACES) mkdirSync(join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id])), { recursive: true })
  return dir
}

const folder = (dir: string, ids: string[]) => join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id]), 'modules', 'journeys')
const fileOf = (dir: string, ids: string[]) => JSON.parse(readFileSync(join(folder(dir, ids), 'journeys.json'), 'utf8')) as { journeys: Record<string, { slug: string; steps: Record<string, unknown>[] }> }
const step = (title: string, over: Record<string, unknown> = {}) => ({ title, body: '', refs: [], notes: [], ...over })
const journey = (slug: string, over: Partial<Journey> = {}): Journey => journeySchema.parse({ slug, title: slug || 'Root', ...over })

describe('a journey is named by its space', () => {
  test('Root, depth 1 and depth 3 are keys; a path out of the tree is not', () => {
    for (const key of ['', 'auth', 'auth/login/forms']) expect(isJourneyKey(key)).toBe(true)
    for (const key of ['/', 'auth/', '../x', 'Auth', 'a//b', null]) expect(isJourneyKey(key)).toBe(false)
  })
})

describe('on the tree of spaces', () => {
  test('each space keeps its own journey in its own folder, Root, depth 1 and depth 3 alike, and a read gives every one', () => {
    const dir = onTree(project('writing'))
    knowTree(dir, { tree, holds: [] })
    for (const key of ['', 'auth', 'auth/login/forms']) {
      const made = createJourney(dir, key, {})
      expect(made.ok).toBe(true)
    }
    expect(fileOf(dir, []).journeys['']!.slug).toBe('')
    expect(fileOf(dir, ['auth']).journeys.auth!.slug).toBe('auth')
    expect(fileOf(dir, ['auth', 'login', 'forms']).journeys.forms!.slug).toBe('forms')
    const store = held(dir)
    expect(store.trouble).toBeNull()
    expect(Object.keys(store.journeys).sort()).toEqual(['', 'auth', 'auth/login/forms'])
    /* Read back as their keys, titled by their spaces. */
    expect(journeyIn(store, 'auth/login/forms')).toMatchObject({ slug: 'auth/login/forms', title: 'Forms' })
    expect(journeyIn(store, '')).toMatchObject({ slug: '', title: 'Root' })
    /* Each publishes its plan in its own folder. */
    for (const ids of [[], ['auth'], ['auth', 'login', 'forms']]) expect(existsSync(join(folder(dir, ids), 'steps.json'))).toBe(true)
  })

  test('a step that is a child space keeps its outcomes and mark in the child’s folder, at every depth', () => {
    const dir = onTree(project('own'))
    knowTree(dir, { tree, holds: [] })
    const marked = { at: '2026-12-08T10:00:00.000Z', says: 'shipped' }
    const doneWhen = [{ id: 'works', text: 'It works', done: false }]
    for (const [key, part, child] of [['', 'auth', ['auth']], ['auth/login', 'forms', ['auth', 'login', 'forms']], ['auth/login/forms', 'reset', ['auth', 'login', 'forms', 'reset']]] as const) {
      const written = writeJourney(dir, journey(key, { steps: [step('Child', { part, marked, doneWhen }), step('Loose', { marked })] }))
      expect(written.ok).toBe(true)
      const own = JSON.parse(readFileSync(join(folder(dir, [...child]), 'steps.json'), 'utf8')) as { own?: unknown }
      expect(own.own).toEqual({ doneWhen, marked })
      /* Not in the parent's entry; a loose step keeps its own. */
      const ids = key ? key.split('/') : []
      const entry = fileOf(dir, ids).journeys[ids.at(-1) ?? '']!
      expect(entry.steps[0]!.marked).toBeUndefined()
      expect(entry.steps[0]!.doneWhen).toBeUndefined()
      expect(entry.steps[1]!.marked).toEqual(marked)
      /* Every reader still sees it on the step. */
      expect(journeyIn(held(dir), key)!.steps[0]).toMatchObject({ marked, doneWhen })
    }
  })

  test('the flat file moves in once: each epic’s journey into the space that holds it now; the old file kept', () => {
    const dir = project('moving')
    knowTree(dir, null)
    expect(writeJourney(dir, journey('auth', { steps: [step('Login', { part: 'login', marked: { at: '2026-12-08T10:00:00.000Z' } })] })).ok).toBe(true)
    expect(writeJourney(dir, journey('billing')).ok).toBe(true)
    expect(writeJourney(dir, journey('retired')).ok).toBe(true)
    const flat = join(dir, '.kehikot', 'journeys', 'journeys.json')
    const old = readFileSync(flat, 'utf8')
    onTree(dir)
    /* Not read until the host says what the tree is. */
    expect(held(dir).trouble).toContain('no Kehikot host has said what that tree is')
    knowTree(dir, { tree, holds: [{ epic: 'billing', path: ['auth', 'billing'] }] })
    const store = held(dir)
    expect(store.trouble).toBeNull()
    expect(Object.keys(store.journeys).sort()).toEqual(['auth', 'auth/billing'])
    expect(fileOf(dir, ['auth', 'billing']).journeys.billing!.slug).toBe('billing')
    /* The step's own facts reach its child's folder when its plan is published. */
    expect(journeyIn(store, 'auth')!.steps[0]!.marked).toEqual({ at: '2026-12-08T10:00:00.000Z' })
    expect(existsSync(join(dir, '.kehikot', 'modules', 'journeys', 'moved.json'))).toBe(true)
    expect(readFileSync(flat, 'utf8')).toBe(old)
  })

  test('a space no longer in the tree is refused, and nothing is written', () => {
    const dir = onTree(project('gone'))
    knowTree(dir, { tree, holds: [] })
    const out = writeJourney(dir, journey('auth/nowhere/deep'))
    expect(out.ok).toBe(false)
    expect(existsSync(join(dir, '.kehikot', 'spaces', 'auth', 'spaces', 'nowhere'))).toBe(false)
  })
})

describe('the page’s door names a journey by its space', () => {
  test('Root, depth 1 and depth 3 are read by their keys', () => {
    const dir = onTree(project('door'))
    knowTree(dir, { tree, holds: [] })
    for (const key of ['', 'auth', 'auth/login/forms']) expect(createJourney(dir, key, {}).ok).toBe(true)
    for (const [key, title] of [['', 'Root'], ['auth', 'Auth'], ['auth/login/forms', 'Forms']] as const) {
      const reply = answerAt('GET', '/api/journey', new URLSearchParams({ project: dir, slug: key }), null, null)
      expect(reply?.status).toBe(200)
      expect((reply?.body as { journey: { slug: string; title: string } }).journey).toMatchObject({ slug: key, title })
    }
    const list = answerAt('GET', '/api/journeys', new URLSearchParams({ project: dir }), null, null)
    expect((list?.body as { journeys: { slug: string }[] }).journeys.map((one) => one.slug).sort()).toEqual(['', 'auth', 'auth/login/forms'])
  })
})

describe('kept the flat way', () => {
  test('only an epic has a journey; Root and a deeper space are refused in words', () => {
    const dir = project('flat')
    for (const key of ['', 'auth/login']) {
      const out = createJourney(dir, key, { title: 'x' })
      expect(out.ok).toBe(false)
      expect(out.ok ? '' : out.error).toContain('one journey per epic')
    }
    expect(createJourney(dir, 'auth', { title: 'Auth' }).ok).toBe(true)
  })
})
