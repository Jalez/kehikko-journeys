import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'bun:test'
import { HOST_CALLER, KEHIKOT_DIR, SERVICE_CALLER_HEADER, SERVICE_PASS_HEADER, moduleFolder } from 'kehikot-module-protocol'
import { beforeInfo } from 'kehikot-module-protocol/serve'

import { BRIEF_PATH, briefDoor } from '../briefDoor.ts'
import { answerAt as answer } from '../doors.ts'
import { KINDS_FILE, changeKinds, readKinds, takeBackKinds } from '../kindsStore.ts'
import { ID } from '../manifest.ts'
import { briefOf } from '../src/brief.ts'
import { SHIPPED_KINDS, editKinds, kindOfStep, kindsIn, type WorkKind } from '../src/workKinds.ts'

/** Kinds of work, a table per project (#75): kept, edited with Take back, and told to a step's conversation when it starts. */

const made: string[] = []
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

const road = {
  slug: 'road',
  title: 'Road',
  steps: [
    { title: 'Draft it', body: 'Do', refs: ['gh#2'], notes: [], part: 'draft' },
    { title: 'Wire it', body: '', refs: ['gh#3'], notes: [], part: 'wire', doneWhen: [{ id: 'own', text: 'Its own outcome', done: false }] },
  ],
  groups: [
    { id: 'draft', heading: 'Draft it', refs: [] },
    { id: 'wire', heading: 'Wire it', refs: [] },
  ],
}

function project() {
  const root = mkdtempSync(join(tmpdir(), 'journeys-kinds-'))
  made.push(root)
  const dir = join(root, KEHIKOT_DIR, moduleFolder(ID))
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'journeys.json')
  writeFileSync(file, `${JSON.stringify({ version: 1, journeys: { road } }, null, 2)}\n`)
  const call = (name: string, args: Record<string, unknown> = {}) =>
    (
      answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { project: root, ...args } } }, null)?.body as {
        result: { content: { text: string }[] }
      }
    ).result.content[0]!.text
  const journey = () => (JSON.parse(readFileSync(file, 'utf8')) as { journeys: { road: Record<string, unknown> & { steps: Record<string, unknown>[] } } }).journeys.road
  return { root, dir, kindsFile: join(dir, KINDS_FILE), call, journey }
}

const names = (kinds: readonly WorkKind[]) => kinds.map((one) => one.name)

describe('the table', () => {
  test('four ship, and until one is edited there is no file: nothing is written into the project by reading', () => {
    const at = project()
    expect(names(SHIPPED_KINDS)).toEqual(['Development', 'Review', 'CI fix', 'Investigation'])
    const read = readKinds(at.root)
    expect(names(read.kinds)).toEqual(['Development', 'Review', 'CI fix', 'Investigation'])
    expect(read.kept).toBe(false)
    expect(at.call('list_kinds')).toContain('nobody has edited them here yet')
    expect(existsSync(at.kindsFile)).toBe(false)
  })

  test('an edit writes the whole table with its dataVersion, and is kept with a Take back', () => {
    const at = project()
    const out = changeKinds(at.root, { set: { id: 'review', name: 'Review', words: 'Read it twice.' } }, 'person')
    expect(out.ok).toBe(true)
    const file = JSON.parse(readFileSync(at.kindsFile, 'utf8')) as { dataVersion: number; kinds: WorkKind[] }
    expect(file.dataVersion).toBe(1)
    expect(file.kinds.find((one) => one.id === 'review')!.words).toBe('Read it twice.')
    expect(names(file.kinds)).toEqual(['Development', 'Review', 'CI fix', 'Investigation'])
    /* Taking back the first edit leaves no file: the shipped four are the table again. */
    const back = takeBackKinds(at.root, out.ok ? out.change!.id : '')
    expect(back.ok).toBe(true)
    expect(existsSync(at.kindsFile)).toBe(false)
  })

  test('Take back is refused once the table was edited since, and nothing changes', () => {
    const at = project()
    const first = changeKinds(at.root, { set: { name: 'Docs' } }, 'agent')
    changeKinds(at.root, { move: 'docs', by: -1 }, 'person')
    const back = takeBackKinds(at.root, first.ok ? first.change!.id : '')
    expect(back).toMatchObject({ ok: false })
    expect(names(readKinds(at.root).kinds)).toEqual(['Development', 'Review', 'CI fix', 'Docs', 'Investigation'])
  })

  test('a file that will not read is said and left as it is', () => {
    const at = project()
    writeFileSync(at.kindsFile, '{ not json')
    expect(readKinds(at.root).trouble).toContain('could not be read')
    expect(changeKinds(at.root, { set: { name: 'Docs' } }, 'person')).toMatchObject({ ok: false })
    expect(readFileSync(at.kindsFile, 'utf8')).toBe('{ not json')
  })

  test('edits refuse in words: no name, a clash, an unknown id; an edit that changes nothing keeps no change', () => {
    const kinds = [...SHIPPED_KINDS]
    expect(editKinds(kinds, { set: { name: '  ' } })).toMatchObject({ ok: false })
    expect(editKinds(kinds, { set: { name: 'review' } })).toMatchObject({ ok: false, error: expect.stringContaining('already') })
    expect(editKinds(kinds, { remove: 'nope' })).toMatchObject({ ok: false })
    expect(editKinds(kinds, { set: { id: 'review', name: 'Review' } })).toMatchObject({ ok: true, changed: false })
    expect(kindsIn({ kinds: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }, { id: 'Bad Id', name: 'C' }] })!.map((one) => one.name)).toEqual(['A'])
  })
})

describe('an agent edits the kinds, and the person can take it back', () => {
  test('set_kind, then take_back with the change it names', () => {
    const at = project()
    const said = at.call('set_kind', { name: 'Security review', words: 'Look for what an attacker would.', doneWhen: ['Findings are on the change'] })
    expect(said).toContain('Added the kind “Security review”')
    const change = /change ([0-9a-f]{12})/.exec(said)![1]!
    expect(at.call('list_kinds')).toContain('security-review\tSecurity review')
    expect(at.call('list_kinds')).toContain(`change ${change}`)
    expect(at.call('take_back', { change })).toContain('Took back')
    expect(at.call('list_kinds')).not.toContain('Security review')
  })

  test('remove_kind and move_kind', () => {
    const at = project()
    at.call('remove_kind', { id: 'ci-fix' })
    at.call('move_kind', { id: 'investigation', by: -1 })
    expect(names(readKinds(at.root).kinds)).toEqual(['Development', 'Investigation', 'Review'])
  })
})

describe('a step’s kind, and an epic’s', () => {
  test('a step takes a kind the table has, and only such a kind; "" takes it off', () => {
    const at = project()
    expect(at.call('patch_step', { slug: 'road', step: 'draft', kind: 'nope' })).toContain('is not a kind of work here')
    expect(at.journey().steps[0]!.kind).toBeUndefined()
    at.call('patch_step', { slug: 'road', step: 'draft', kind: 'review' })
    expect(at.journey().steps[0]!.kind).toBe('review')
    at.call('patch_step', { slug: 'road', step: 'draft', kind: '' })
    expect(at.journey().steps[0]!.kind).toBeUndefined()
  })

  test('an epic names the kind its steps are made as and what every step keeps to; a step’s own kind wins', () => {
    const at = project()
    expect(at.call('set_journey', { slug: 'road', kind: 'nope' })).toContain('is not a kind of work here')
    at.call('set_journey', { slug: 'road', kind: 'review', keeps: 'Only Maria’s merge requests.' })
    expect(at.journey()).toMatchObject({ kind: 'review', keeps: 'Only Maria’s merge requests.' })
    const kinds = readKinds(at.root).kinds
    expect(kindOfStep(kinds, at.journey() as { kind?: unknown }, {})!.id).toBe('review')
    expect(kindOfStep(kinds, at.journey() as { kind?: unknown }, { kind: 'ci-fix' })!.id).toBe('ci-fix')
    at.call('set_journey', { slug: 'road', kind: '', keeps: '' })
    expect(Object.hasOwn(at.journey(), 'kind')).toBe(false)
    expect(Object.hasOwn(at.journey(), 'keeps')).toBe(false)
  })
})

describe('what a start tells', () => {
  const kinds = SHIPPED_KINDS
  test('a step of no kind is told exactly what it was told before kinds', () => {
    expect(briefOf(road, 0, kinds)).toEqual(briefOf(road, 0))
    const brief = briefOf(road, 0, kinds)!.brief
    expect(brief.startsWith('You are asked to do one step of a plan. The lines that begin with ">" are the plan’s own words')).toBe(true)
    expect(brief).not.toContain('How this work is done')
  })

  test('a step of a kind is told its words first, and its Done when where it has none of its own', () => {
    const brief = briefOf({ ...road, steps: [{ ...road.steps[0]!, kind: 'review' }, road.steps[1]!] }, 0, kinds)!.brief
    const words = brief.indexOf('> Review the change the step names.')
    expect(words).toBeGreaterThan(-1)
    expect(words).toBeLessThan(brief.indexOf('> Draft it'))
    expect(brief).toContain('How this work is done: it is Review work')
    expect(brief).toContain('Done when (the default for Review work')
    expect(brief).toContain('> [ ] The review is left on the change')
  })

  test('a step’s own Done when wins over its kind’s', () => {
    const brief = briefOf({ ...road, kind: 'development' }, 1, kinds)!.brief
    expect(brief).toContain('> Build what the step describes.')
    expect(brief).toContain('> [ ] Its own outcome')
    expect(brief).not.toContain('The change is merged')
    expect(brief).not.toContain('the default for')
  })

  test('what the epic keeps to is told to every step', () => {
    const brief = briefOf({ ...road, keeps: 'Only Maria’s merge requests.' }, 1, kinds)!.brief
    expect(brief).toContain('every step of this epic keeps to')
    expect(brief).toContain('> Only Maria’s merge requests.')
  })

  test('the words are whatever the table says: a renamed kind is told as renamed, and nothing asks its name', () => {
    const renamed = kinds.map((one) => (one.id === 'review' ? { ...one, name: 'Code reading', words: 'Read slowly.' } : one))
    const brief = briefOf({ ...road, kind: 'review' }, 0, renamed)!.brief
    expect(brief).toContain('it is Code reading work')
    expect(brief).toContain('> Read slowly.')
    /* No code but the shipped table spells a kind's name. */
    for (const file of ['../src/brief.ts', '../kindsStore.ts', '../doors.ts', '../src/journeys.ts', '../src/view/kindsPanel.tsx']) {
      const text = readFileSync(new URL(file, import.meta.url), 'utf8')
      for (const name of ['Development', "'Review'", 'CI fix', 'Investigation', "'review'", "'development'", "'ci-fix'", "'investigation'"]) expect(text).not.toContain(name)
    }
  })

  test('the host’s steps.brief tells the same, with the project’s own table', async () => {
    const at = project()
    changeKinds(at.root, { set: { id: 'review', name: 'Review', words: 'Our own way of reviewing.' } }, 'person')
    at.call('patch_step', { slug: 'road', step: 'draft', kind: 'review' })
    const request = new Request(`http://127.0.0.1:1${BRIEF_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: 'p'.repeat(32) },
      body: JSON.stringify({ project: at.root, epic: 'road', step: 'draft' }),
    })
    const door = briefDoor({ vouch: async () => ({ ok: true as const }), project: async (path: string) => ({ ok: true as const, path }) })
    const response = await door(request, beforeInfo(request))
    const body = (await response!.json()) as { brief: string }
    expect(body.brief).toContain('> Our own way of reviewing.')
    expect(readdirSync(at.dir)).toContain(KINDS_FILE)
  })
})
