import { expect } from 'bun:test'
import { briefDoor } from '../briefDoor.ts'
import { DECISION_PATH } from '../decision.ts'
import { gatesOf } from '../src/gates.ts'
import { skillPath } from 'kehikot-module-protocol'
import { defineSteps } from 'kehikot-module-protocol/testing/gherkin'

import { MANIFEST, answer } from '../doors.ts'

import { names } from './steps-given.ts'
import type { JourneysWorld } from './world.ts'

/** What an agent does at Journeys' MCP door, and what it is told; what Kehikot reads of the skill Journeys offers. */

const told = (w: JourneysWorld) => {
  if (!w.told) throw new Error('the agent has called nothing yet')
  return w.told
}

/** A step named by the sub-space it is the step of. */
const step = (w: JourneysWorld, part: unknown) => ({ step: w.id(String(part)) })

/** A gate's id, by its title, as `get_journey` and the page have it. */
async function gateId(w: JourneysWorld, space: string, title: string): Promise<string> {
  await w.read(space)
  const gate = (w.journey().gates ?? []).find((one) => one.title === title)
  if (!gate) throw new Error(`"${space}" has no gate "${title}"`)
  return gate.id
}

/** The change id an answer gave, for `take_back`. */
const changeIn = (text: string): string => {
  const found = /\b([0-9a-f]{12})\b/.exec(text)
  if (!found) throw new Error(`the agent was given no change to take back:\n${text}`)
  return found[1]!
}

const inboxReply = (body: Record<string, unknown>) => {
  expect(MANIFEST.services?.['steps.decision']).toEqual({ answer: DECISION_PATH })
  const url = new URL(DECISION_PATH, 'http://localhost')
  return async (patch: Record<string, unknown>, trusted = true) => {
    const door = trusted ? briefDoor({ vouch: async () => ({ ok: true }) }) : briefDoor()
    const request = new Request(url, { method: 'POST', body: JSON.stringify({ ...body, ...patch }) })
    return (await door(request, { url, asker: 'program', ticket: null, secret: true, session: true }))?.status
  }
}

let lastMove = ''

export const agentWriteSteps = defineSteps<JourneysWorld>((define) => {
  define('the agent begins its own journey', (w) => w.call('create_journey', {}))
  define('the agent writes the step {string} for {string}, naming {string}', (w, title, part, refs) => w.call('set_step', { title, part: w.id(String(part)), refs: names(String(refs)) }))
  define('the agent retitles {string} as {string}', (w, part, title) => w.call('patch_step', { ...step(w, part), title }))
  define('the agent retitles {string} as {string} and {string} as {string} in one write', (w, a, one, b, two) => {
    const id = (name: unknown) => (String(name) === 'Nowhere' ? 'nowhere' : w.id(String(name)))
    return w.call('patch_steps', { steps: [{ step: id(a), title: one }, { step: id(b), title: two }] })
  })
  define('the agent moves {string} to {int}', (w, part, to) => w.call('move_step', { ...step(w, part), to }))
  define('the agent removes {string}', (w, part) => w.call('remove_step', step(w, part)))
  define('the agent titles its journey {string} with the lede {string}', (w, title, lede) => w.call('set_journey', { title, lede }))

  define('the agent files {string} under {string} in {string}', (w, part, objective, space) => w.write('patch_step', String(space), { ...step(w, part), under: w.id(String(objective)) }))
  define('the agent says {string} waits on {string} in {string}', (w, part, before, space) => w.write('set_dependency', String(space), { ...step(w, part), after: [w.id(String(before))] }))
  define('the agent gives {string} the phases {string}', (w, space, list) =>
    w.write('set_journey', String(space), { phases: names(String(list)).map((title) => ({ id: title.toLowerCase().replace(/\W+/g, '-'), title })) }),
  )
  define('the agent puts {string} in the phase {string} in {string}', (w, part, phase, space) =>
    w.write('patch_step', String(space), { ...step(w, part), phase: String(phase).toLowerCase().replace(/\W+/g, '-') }),
  )
  define('Inbox answers {string} with {string} for {string} in {string} and retries', async (w, question, answer, part, space) => {
    const gate = await gateId(w, String(space), String(question))
    const body = { project: w.dir, space: w.path(String(space)), step: w.id(String(part)), gate, question, answer }
    const send = inboxReply(body)
    expect(await send({ space: body.space.slice(0, -1) })).toBe(409)
    expect(await send({}, false)).toBe(403)
    expect(await send({ question: 'An earlier question' })).toBe(409)
    expect(await send({ step: w.id('Receipt') })).toBe(409)
    expect(await send({ space: [] })).toBe(409)
    expect(await send({ answer: ' ' })).toBe(400)
    expect(await send({})).toBe(200)
    expect(await send({})).toBe(200)
    expect(await send({ answer: 'Changed' })).toBe(409)
  })
  define('the decision {string} for {string} in {string} requires {string} and Inbox tries to answer', async (w, question, part, space, ref) => {
    const gate = await gateId(w, String(space), String(question))
    await w.write('set_gate', String(space), { gate, ref })
    const send = inboxReply({ project: w.dir, space: w.path(String(space)), step: w.id(String(part)), gate, question })
    expect(await send({ answer: 'Yes' })).toBe(409)
  })
  define('the decision {string} keeps {string} for {string}', (w, question, answer, part) => {
    const gate = gatesOf(w.journey()).find(one => one.title === question)
    expect(gate?.answer).toBe(String(answer))
    expect(gate?.answeredStep).toBe(w.id(String(part)))
  })
  define('the agent adds the decision gate {string} for {string}, holding {string} in {string}', (w, title, owner, part, space) =>
    w.write('set_gate', String(space), { kind: 'decision', title, owner, blocks: [w.id(String(part))] }),
  )
  define('the agent marks the gate {string} done on the word of {string} in {string}', async (w, title, by, space) =>
    w.write('set_gate', String(space), { gate: await gateId(w, String(space), String(title)), state: 'done', by }),
  )
  define('the agent removes the gate {string} in {string}', async (w, title, space) => w.write('remove_gate', String(space), { gate: await gateId(w, String(space), String(title)) }))
})

export const agentLifeSteps = defineSteps<JourneysWorld>((define) => {
  define('the agent closes {string} with {string}', (w, part, says) => w.call('close_step', { ...step(w, part), says }))
  define('the agent reopens {string}', (w, part) => w.call('reopen_step', step(w, part)))
  define('the agent sets {string} aside', (w, part) => w.call('set_aside', step(w, part)))
  define('the agent drops {string} with {string}', (w, part, says) => w.call('drop_step', { ...step(w, part), says }))
  define('the agent moves {string} to the journey of {string}', async (w, part, space) => {
    await w.call('move_step_out', { ...step(w, part), to: w.key(String(space)) })
    lastMove = changeIn(told(w).text)
  })
  define('the agent takes back the move', (w) => w.call('take_back', { change: lastMove }))
  define('the agent lets step {int} stand alone', (w, position) => w.call('move_step_out', { position, alone: true }))
  define('the agent lets {string} stand alone', (w, part) => w.call('move_step_out', { ...step(w, part), alone: true }))
  define('the agent lets {string} stand alone in {string}', (w, part, space) => w.call('move_step_out', { ...step(w, part), alone: true, into: w.path(String(space)) }))
  define('the agent makes an epic of {string}', (w, space) => w.call('make_epic', { space: w.path(String(space)) }))
  define('the agent makes an epic of the step that stands alone', async (w) => w.call('make_epic', { slug: await w.alone() }))

  define('the agent starts {string}', (w, part) => w.call('start_step', step(w, part)))
  define('the agent starts step {int}', (w, position) => w.call('start_step', { position }))
  define('Kehikot was asked to start {string} in {string}', (w, title, part) => {
    const start = w.host.calls.find((one) => one.op === 'start')
    if (!start || start.body.title !== title || String(start.body.space) !== String(w.path(String(part)))) throw new Error(`Kehikot was asked: ${JSON.stringify(w.host.calls)}`)
  })
  define('the brief it was given names {string}', (w, said) => {
    const brief = String(w.host.calls.find((one) => one.op === 'start')?.body.brief ?? '')
    if (!brief.includes(String(said))) throw new Error(`the brief:\n${brief}`)
  })
  define('Kehikot was asked to start nothing', (w) => {
    if (w.host.calls.length) throw new Error(`Kehikot was asked: ${JSON.stringify(w.host.calls)}`)
  })
})

export const agentReadSteps = defineSteps<JourneysWorld>((define) => {
  define('the agent lists the journeys of {string}', (w, space) => w.call('list_journeys', { space: w.path(String(space)) }))
  define('the agent reads its own journey', (w) => w.call('get_journey', {}))
  define('the agent asks for the next step', (w) => w.call('next_step', {}))
  define('the agent asks for the next step, saying {string} is closed', (w, ref) => w.call('next_step', { closed: [ref] }))
  define('the agent points at {string} in {string}, saying {string}', (w, part, space, say) => w.call('focus_step', { space: w.path(String(space)), ...step(w, part), say }))
  define('an agent with no place in Kehikot writes the step {string}', (w, title) => w.call('set_step', { title }, null))
  define('the agent writes a step into a folder that is not a project', async (w) => {
    await w.call('set_step', { title: 'Anything', space: [], project: `${w.dir}-not-a-project` })
  })

  define('the agent reads {string}', (w, line) => {
    const said = told(w)
    if (said.failed || !said.text.includes(String(line))) throw new Error(`the agent read${said.failed ? ', as a failure' : ''}:\n${said.text}`)
  })
  define('the agent does not read {string}', (w, line) => {
    if (told(w).text.includes(String(line))) throw new Error(`the agent read:\n${told(w).text}`)
  })
  define('the agent is refused with {string}', (w, said) => {
    const one = told(w)
    if (!one.failed || !one.text.includes(String(said))) throw new Error(`the agent was told${one.failed ? ', as a failure' : ''}: ${one.text}`)
  })

  define('Kehikot reads the skills Journeys offers', async w => {
    for (const { name } of MANIFEST.declares?.skills ?? []) {
      const reply = await answer('GET', skillPath(name), new URLSearchParams(), null, null)
      const text = reply?.raw?.bytes
      if (typeof text !== 'string' || !text.trim()) throw new Error('Empty skill: ' + name)
      w.skills.set(name, text)
    }
  })
  define('Journeys offers {string}', (w, name) => {
    const offered = [...w.skills.keys()]
    if (!offered.includes(String(name))) throw new Error(`Journeys offers ${JSON.stringify(offered)}`)
  })
  define('the text of {string} has the agent use {string} and {string}', async (_w, name, a, b) => {
    const said = await answer('GET', skillPath(String(name)), new URLSearchParams(), null, null)
    const text = said?.raw?.bytes
    if (typeof text !== 'string') throw new Error(`Journeys serves no text for ${name}`)
    for (const tool of [a, b]) if (!text.includes(String(tool))) throw new Error(`${name} does not name ${tool}`)
  })
})
