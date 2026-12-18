import { defineSteps } from 'kehikot-module-protocol/testing/gherkin'

import { outcomesOf } from '../src/doneWhen.ts'
import { gateSaid, gatesOf } from '../src/gates.ts'
import type { SubtreeView } from '../src/kinds.ts'
import { lifeBadge } from '../src/life.ts'
import { phaseOfEach, phasesOf } from '../src/phases.ts'
import { treeOf } from '../src/tree.ts'

import { names } from './steps-given.ts'
import type { JourneysWorld } from './world.ts'

/** What the person does on the Journeys page, and what the page shows them: reading a journey and its tree. */

const same = (said: string, wanted: string, what: string) => {
  if (said !== wanted) throw new Error(`${what} reads:\n  ${said}\nnot:\n  ${wanted}`)
}

const stepOf = (w: JourneysWorld, title: string) => {
  const step = w.journey().steps.find((one) => one.title === title)
  if (!step) throw new Error(`the journey has no step "${title}"`)
  return step
}

const nodeOf = (w: JourneysWorld, title: string) => {
  const node = treeOf(w.journey().steps).find((one) => one.title === title)
  if (!node) throw new Error(`the page draws no step "${title}"`)
  return node
}

/** A subtree in words: each space with a journey as its count of steps, depth first. */
const subtreeSaid = (node: SubtreeView): string[] => [
  `${node.name}: ${node.journey ? (node.journey.steps.length ? `${node.journey.steps.length} step${node.journey.steps.length === 1 ? '' : 's'}` : 'no steps') : 'no journey'}`,
  ...node.children.flatMap(subtreeSaid),
]

export const readingSteps = defineSteps<JourneysWorld>((define) => {
  define('the person opens the journey of {string}', (w, space) => w.read(String(space)))
  define('the page lists {string}', (w, list) => same(w.steps(), String(list), 'the page'))
  define('step {int} is the step of {string}', (w, n, part) => {
    const step = w.journey().steps[Number(n) - 1]
    if (step?.part !== w.id(String(part))) throw new Error(`step ${n} is the step of ${step?.part ?? 'no part'}`)
  })
  define('the page is told {string}', (w, said) => same(w.open?.error ?? '', String(said), 'the page'))
  define('the page is refused with {string}', (w, said) => {
    if (!w.refused.includes(String(said))) throw new Error(`the page was ${w.refused ? `refused with: ${w.refused}` : `not refused: ${w.said}`}`)
  })

  let read: string[] = []
  define('the person reads every journey under {string}', async (w, space) => {
    read = subtreeSaid(await w.subtree(String(space)))
  })
  define('they read {string}', (_w, said) => same(read.join('; '), String(said), 'the subtree'))

  define('on the page {string} is under {string}', (w, step, objective) => {
    const under = nodeOf(w, String(step)).under
    if (under !== nodeOf(w, String(objective)).id) throw new Error(`"${step}" is under ${under ?? 'the goal'}`)
  })
  define('on the page {string} waits on {string}', (w, step, before) => {
    const after = nodeOf(w, String(step)).after
    if (!after.includes(nodeOf(w, String(before)).id)) throw new Error(`"${step}" waits on ${after.join(', ') || 'nothing'}`)
  })
  define('the phases read {string}', (w, list) => same(phasesOf(w.journey() as { phases?: unknown }).map((one) => one.title).join(', '), String(list), 'the phases'))
  define('on the page {string} is in the phase {string}', (w, title, phase) => {
    const at = w.journey().steps.findIndex((one) => one.title === title)
    const id = phaseOfEach(w.journey().steps)[at]?.phase
    const name = phasesOf(w.journey() as { phases?: unknown }).find((one) => one.id === id)?.title
    if (name !== phase) throw new Error(`"${title}" is in ${name ?? 'no phase'}`)
  })

  define('the gate {string} reads {string}', (w, title, said) => {
    const gate = gatesOf(w.journey()).find((one) => one.title === title)
    if (!gate) throw new Error(`the journey has no gate "${title}"`)
    const line = gateSaid(gate).replace(/ at \S+$/, '')
    if (!line.endsWith(String(said))) throw new Error(`the gate reads: ${line}`)
  })
  define('the journey has no gates', (w) => {
    const gates = gatesOf(w.journey())
    if (gates.length) throw new Error(`the journey has ${gates.map(gateSaid).join('; ')}`)
  })
  define('the footer reads {string}', (w, said) => same(w.footer(), String(said), 'the footer'))
  define('the page lights step {int} with {string}', (w, n, say) => {
    if (w.pointing?.step !== Number(n) || w.pointing.say !== say) throw new Error(`the page lights ${JSON.stringify(w.pointing)}`)
  })
  define('{string} reads {string}', (w, title, said) => same(lifeBadge(stepOf(w, String(title)))?.title ?? '', String(said), `"${title}"`))
  define('the journey is titled {string} with the lede {string}', (w, title, lede) => same(`${w.journey().title} / ${w.journey().lede}`, `${title} / ${lede}`, 'the journey'))
  define('the journey is of the kind {string}, keeping to {string}', (w, kind, keeps) => same(`${w.journey().kind} / ${w.journey().keeps}`, `${kind} / ${keeps}`, 'the journey'))
  define('the page offers a Take back of {string}', (w, said) => {
    const changes = w.journey().changes ?? []
    if (!changes.some((one) => one.said.includes(String(said)))) throw new Error(`the page offers ${changes.map((one) => one.said).join('; ') || 'nothing'} to take back`)
  })
})

export const writingSteps = defineSteps<JourneysWorld>((define) => {
  define('the person begins the journey of {string}', (w, space) => w.press('/api/journey', { slug: w.key(String(space)) }))
  define('the parts with no step yet are {string}', (w, list) => {
    const taken = new Set(w.journey().steps.map((one) => one.part))
    same((w.journey().listed ?? []).filter((one) => !taken.has(one.id)).map((one) => one.name).join(', '), String(list), 'the parts with no step')
  })
  define('the person writes the step of {string} as {string}, naming {string}', async (w, part, title, refs) => {
    await w.press('/api/step', { slug: w.journey().slug, position: w.journey().steps.length + 1, part: w.id(String(part)), title, refs: names(String(refs)) })
    if (w.refused) throw new Error(`the page was refused: ${w.refused}`)
  })
  define('the person rewrites {string} as {string}, naming {string}', (w, was, title, refs) => w.pressStep('/api/step', String(was), { title, refs: names(String(refs)) }))
  define('the person moves {string} to {int}', (w, title, to) => w.pressStep('/api/step/move', String(title), { to }))
  define('the person removes {string}', (w, title) => w.pressStep('/api/step/remove', String(title)))
  define('the person closes {string} with {string}', (w, title, says) => w.pressStep('/api/step/close', String(title), { says }))
  define('the person tries to close {string} with {string}', async (w, title, says) => {
    await w.press('/api/step/close', { slug: w.journey().slug, ...w.where(String(title)), says })
  })
  define('the person reopens {string}', (w, title) => w.pressStep('/api/step/reopen', String(title)))
  define('the person sets {string} aside', (w, title) => w.pressStep('/api/step/aside', String(title), { aside: true }))
  define('the person resumes {string}', (w, title) => w.pressStep('/api/step/aside', String(title), { aside: false }))
  define('the person drops {string} with {string}', (w, title, says) => w.pressStep('/api/step/drop', String(title), { says }))

  define('the person moves {string} to the journey of {string}', (w, title, space) => w.pressStep('/api/step/move-out', String(title), { to: w.key(String(space)) }))
  define('the person lets {string} stand alone', (w, title) => w.standAlone(String(title)))
  define('Kehikot made the space {string} at Root', (w, name) => {
    if (!w.host.tree.some((one) => one.name === name)) throw new Error(`Root holds ${w.host.tree.map((one) => one.name).join(', ')}`)
  })
  define('the space {string} has no journey', async (w, name) => {
    await w.read(String(name))
    if (!w.open?.error.startsWith('this project does not hold a journey called')) throw new Error(`the page opened ${w.open?.journey?.slug ?? w.open?.error}`)
  })
  define('the person takes back the move', (w) => takeBack(w))
  define('the person takes back making it an epic', (w) => takeBack(w))
  define('the person opens the step that stands alone', async (w) => w.readKey(await w.alone()))
  define('the person opens the epic made of that step', async (w) => w.readKey(await w.alone()))
  define('it stands alone', (w) => {
    if (!w.journey().alone) throw new Error(`${w.journey().slug} does not stand alone`)
  })
  define('it does not stand alone', (w) => {
    if (w.journey().alone) throw new Error(`${w.journey().slug} still stands alone`)
  })
  define('the person makes it an epic', async (w) => {
    await w.press('/api/journey/epic', { slug: w.journey().slug })
    if (w.refused) throw new Error(`the page was refused: ${w.refused}`)
  })
})

async function takeBack(w: JourneysWorld): Promise<void> {
  if (!w.change) throw new Error('the page made no change to take back')
  await w.press('/api/change/take-back', { change: w.change, slug: w.journey().slug })
  if (w.refused) throw new Error(`the Take back was refused: ${w.refused}`)
  if (w.open) await w.readKey(w.open.key)
}

export const doneWhenSteps = defineSteps<JourneysWorld>((define) => {
  define('the person adds {string} to the Done when of {string}', (w, text, title) => w.pressStep('/api/step/done-when', String(title), { change: { add: text } }))
  define('the person ticks {string} on {string}', (w, text, title) => {
    const outcome = outcomesOf(stepOf(w, String(title))).find((one) => one.text === text)
    if (!outcome) throw new Error(`"${title}" has no outcome "${text}"`)
    return w.pressStep('/api/step/done-when', String(title), { change: { tick: outcome.id, done: true } })
  })
  define('the Done when of {string} reads {string}', (w, title, said) =>
    same(outcomesOf(stepOf(w, String(title))).map((one) => `[${one.done ? 'x' : ' '}] ${one.text}`).join('; '), String(said), 'the Done when'),
  )
})
