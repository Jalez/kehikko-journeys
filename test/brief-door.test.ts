import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'bun:test'
import { HOST_CALLER, KEHIKOT_DIR, SERVICE_CALLER_HEADER, SERVICE_PASS_HEADER, moduleFolder } from 'kehikot-module-protocol'
import { beforeInfo } from 'kehikot-module-protocol/serve'

import { BRIEF_PATH, briefDoor } from '../briefDoor.ts'
import { MANIFEST } from '../doors.ts'
import { ID } from '../manifest.ts'
import { briefOf } from '../src/brief.ts'

/**
 * `steps.brief` for Kehikot alone (`briefDoor.ts`): the host asks what an agent asked to do one step is told, and is
 * answered the very title and brief `start_step` and the page send — only when the host vouched for the ask and for
 * the project. Everyone else is refused, and nothing is written.
 */

const made: string[] = []
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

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

function project(): { root: string; file: string } {
  const root = mkdtempSync(join(tmpdir(), 'journeys-brief-'))
  made.push(root)
  const dir = join(root, KEHIKOT_DIR, moduleFolder(ID))
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'journeys.json')
  writeFileSync(file, `${JSON.stringify({ version: 1, journeys: { road } }, null, 2)}\n`)
  return { root, file }
}

const vouched = async () => ({ ok: true as const })
const refused = async () => ({ ok: false as const, why: 'Only Kehikot itself may ask this.' })
const held = async (path: string) => ({ ok: true as const, path })

async function ask(body: unknown, door = briefDoor({ vouch: vouched, project: held }), method = 'POST') {
  const request = new Request(`http://127.0.0.1:1${BRIEF_PATH}`, {
    method,
    headers: { 'content-type': 'application/json', [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: 'p'.repeat(32) },
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })
  const response = await door(request, beforeInfo(request))
  return response ? { status: response.status, body: (await response.json()) as Record<string, unknown> } : null
}

describe('steps.brief', () => {
  test('the manifest provides it, at the door it answers on', () => {
    expect((MANIFEST.services as Record<string, unknown>)['steps.brief']).toEqual({ brief: BRIEF_PATH })
  })

  test('answers the host the title and brief of a step, the same as start_step sends, and writes nothing', async () => {
    const { root, file } = project()
    const before = readFileSync(file, 'utf8')
    const got = await ask({ project: root, epic: 'road', step: 'wire' })
    const built = briefOf(road as never, 1)!
    expect(got).toEqual({ status: 200, body: { title: built.title, brief: built.brief } })
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  test('refuses anyone the host did not vouch for, before reading anything', async () => {
    const { root } = project()
    const got = await ask({ project: root, epic: 'road', step: 'wire' }, briefDoor({ vouch: refused, project: held }))
    expect(got).toEqual({ status: 403, body: { ok: false, error: 'Only Kehikot itself may ask this.' } })
  })

  test('refuses a project the host does not hold', async () => {
    const got = await ask({ project: '/nowhere', epic: 'road', step: 'wire' }, briefDoor({ vouch: vouched, project: async () => ({ ok: false, error: 'Kehikot does not hold that folder.' }) }))
    expect(got).toEqual({ status: 409, body: { ok: false, error: 'Kehikot does not hold that folder.' } })
  })

  test('says what is wrong with the ask, in words', async () => {
    const { root } = project()
    expect((await ask({ project: root, epic: 'road', step: 'nope' }))?.status).toBe(404)
    expect((await ask({ project: root, epic: 'other', step: 'wire' }))?.status).toBe(404)
    expect((await ask({ project: root, epic: '../x', step: 'wire' }))?.status).toBe(400)
    expect((await ask('not json'))?.status).toBe(400)
    expect((await ask(null, undefined, 'GET'))?.status).toBe(405)
  })

  test('hands every other path on, unread', async () => {
    const request = new Request('http://127.0.0.1:1/api/journeys')
    expect(await briefDoor({ vouch: vouched, project: held })(request, beforeInfo(request))).toBeUndefined()
  })
})
