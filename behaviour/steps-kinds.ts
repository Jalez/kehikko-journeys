import { defineSteps } from 'kehikot-module-protocol/testing/gherkin'

import type { JourneysWorld } from './world.ts'

/** The kinds of work: Settings › Kinds on the page, and the agent's kind tools. */

type Kinds = Awaited<ReturnType<JourneysWorld['kinds']>>

let shown: Kinds | null = null

const settings = (): Kinds => {
  if (!shown) throw new Error('Settings › Kinds is not open')
  return shown
}

const kindId = async (w: JourneysWorld, name: string): Promise<string> => {
  const kind = (await w.kinds()).kinds.find((one) => one.name === name)
  if (!kind) throw new Error(`there is no kind "${name}"`)
  return kind.id
}

export const kindsSteps = defineSteps<JourneysWorld>((define) => {
  define('the person opens Settings › Kinds', async (w) => {
    shown = await w.kinds()
  })
  define('the kinds read {string}', (_w, list) => {
    const said = settings().kinds.map((one) => one.name).join(', ')
    if (said !== list) throw new Error(`the kinds read: ${said}`)
  })
  define('the kind {string} is done when {string}', (_w, name, line) => {
    const kind = settings().kinds.find((one) => one.name === name)
    if (kind?.doneWhen.join('; ') !== line) throw new Error(`"${name}" is done when: ${kind?.doneWhen.join('; ')}`)
  })
  define('Settings › Kinds offers {int} edits to take back', (_w, n) => {
    if (settings().changes.length !== n) throw new Error(`Settings › Kinds offers ${settings().changes.length}`)
  })
  define('the person adds the kind {string} whose words are {string} and which is done when {string}', async (w, name, words, line) => {
    await w.press('/api/kinds', { edit: { set: { name, words, doneWhen: [line] } } })
    if (w.refused) throw new Error(`the page was refused: ${w.refused}`)
  })
  define('the person takes back the last edit of the kinds', async (w) => {
    const last = (await w.kinds()).changes.at(-1)
    if (!last) throw new Error('there is no edit of the kinds to take back')
    await w.press('/api/kinds/take-back', { change: last.id })
    if (w.refused) throw new Error(`the page was refused: ${w.refused}`)
  })
  define('the person makes {string} of the kind {string}, keeping to {string}', async (w, space, name, keeps) => {
    await w.press('/api/journey/kind', { slug: w.key(String(space)), kind: await kindId(w, String(name)), keeps })
    if (w.refused) throw new Error(`the page was refused: ${w.refused}`)
  })

  define('the agent adds the kind {string} whose words are {string}', (w, name, words) => w.call('set_kind', { name, words }))
  define('the agent moves the kind {string} up', async (w, name) => w.call('move_kind', { id: await kindId(w, String(name)), by: -1 }))
  define('the agent removes the kind {string}', async (w, name) => w.call('remove_kind', { id: await kindId(w, String(name)) }))
  define('the agent lists the kinds', (w) => w.call('list_kinds', {}))
})
