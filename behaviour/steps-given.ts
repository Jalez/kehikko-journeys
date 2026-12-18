import { defineSteps } from 'kehikot-module-protocol/testing/gherkin'

import { AGENT, AGENT_TOKEN, type JourneysWorld } from './world.ts'

/**
 * The project as it is before the person looks: its spaces (the host's, on the protocol's stand-in Kehikot) and the
 * journeys in them, written the one way they are written, through Journeys' own door.
 */

export const names = (list: string): string[] =>
  list
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean)

export const givenSteps = defineSteps<JourneysWorld>((define) => {
  define('Root holds {string}', (w, list) => {
    for (const name of names(String(list))) w.addSpace([], name)
  })
  define('{string} holds {string}', (w, parent, list) => {
    for (const name of names(String(list))) w.addSpace(w.path(String(parent)), name)
  })
  define("an agent's conversation is in {string}", (w, space) => {
    w.host.place(AGENT_TOKEN, AGENT, w.path(String(space)))
  })
  define('the project keeps its journeys the flat way, from before the tree of spaces', (w) => w.flat())
  /* An agent makes a space with the kehikko door's edit_space: Kehikot's own door, not Journeys'. */
  define('Kehikot made the space {string} at Root for the agent', async (w, name) => {
    await w.createSpace(String(name))
  })
  define('no agent module is on the kehikko', (w) => {
    w.host.agent = false
  })

  define('the journey of {string} is begun', async (w, space) => {
    await w.write('create_journey', String(space), { title: space })
  })
  define('the journey of {string} has the step {string} for {string}, naming {string}', async (w, space, title, part, refs) => {
    await w.write('set_step', String(space), { title, part: w.id(String(part)), refs: names(String(refs)) })
  })
  define('the journey of {string} has a step {string} in no part', async (w, space, title) => {
    await w.write('set_step', String(space), { title })
  })
  define('the agent added the decision gate {string} for {string}, holding {string} in {string}', async (w, title, owner, step, space) => {
    await w.write('set_gate', String(space), { kind: 'decision', title, owner, blocks: [w.id(String(step))] })
  })
})
