import * as api from '../src/store/api.ts'
import { expect, spyOn } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import * as client from 'kehikot-module-protocol/client'
import { dispositionSchema } from 'kehikot-module-protocol'
import { defineSteps } from 'kehikot-module-protocol/testing/gherkin'
import { asksOf } from '../asks.ts'
import { ID, MANIFEST } from '../manifest.ts'
import { CALLER, callCallerTool, type CallerToolName } from '../stepTools.ts'
import { askItems } from '../src/asks.ts'
import { outcomesOf } from '../src/doneWhen.ts'
import { handLink } from '../src/lib/links.ts'
import { planStepIds } from '../src/part.ts'
import { sectionOf } from '../src/section.ts'
import { ReadingProvider } from '../src/view/reading.tsx'
import { reading, row } from '../visual/reading.ts'
import { CALL_SERVICE } from '../wire/methods.ts'
import type { JourneysWorld } from './world.ts'

// Capture the page's store at construction without ever starting a connection.
const factory = spyOn(client, 'hostStore')
Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() })
const page = await import('../src/journeys.ts')
const host = factory.mock.results[0]!.value as ReturnType<typeof client.hostStore>
factory.mockRestore()
Reflect.deleteProperty(globalThis, 'window')
const { Card } = await import('../src/view/card.tsx')
const url = 'https://github.com/org/repo/issues/2'
const first = (w: JourneysWorld) => planStepIds(w.journey().steps)[0]!

async function onPage(w: JourneysWorld, act: () => void | Promise<void>) {
  const snapshot = { ...page.getSnapshot() }
  Object.assign(page.getSnapshot(), { epic: w.journey().slug, journey: w.journey() })
  const connection = spyOn(host, 'connection').mockReturnValue({ greeted: () => true } as NonNullable<ReturnType<typeof host.connection>>)
  const get = spyOn(host, 'get').mockReturnValue({ ...host.get(), where: 'hosted', answers: [CALL_SERVICE] })
  const request = spyOn(host, 'request').mockResolvedValue({ outcome: 'asked' })
  try {
    await act()
    return request.mock.calls.slice()
  } finally {
    connection.mockRestore()
    get.mockRestore()
    request.mockRestore()
    Object.assign(page.getSnapshot(), snapshot)
  }
}

async function own(w: JourneysWorld, name: CallerToolName, args: Record<string, unknown>) {
  const resolve = spyOn(CALLER, 'resolve').mockResolvedValue({
    ok: true, step: { module: ID, epic: w.journey().slug, id: first(w) },
    project: w.dir, conversation: 'worker', token: null,
  })
  const record = spyOn(CALLER, 'record').mockRejectedValue(new Error('Offline record'))
  try {
    return await callCallerTool(name, new URLSearchParams(), args)
  } finally {
    resolve.mockRestore()
    record.mockRestore()
  }
}

function firstCard(w: JourneysWorld) {
  const journey = w.journey()
  return renderToStaticMarkup(
    <ReadingProvider value={{ live: w.live, journey }}>
      <Card refName={journey.steps[0]!.refs[0]!} />
    </ReadingProvider>,
  )
}

export const canvasSteps = defineSteps<JourneysWorld>(define => {
  define('the tracker reports an open change without a review status', w => {
    w.live = reading([row(w.journey().steps[0]!.refs[0]!, { state: 'open' })])
  })
  define('the tracker reports an open change with review status {string}', (w, review) => {
    if (review !== 'required' && review !== 'approved' && review !== 'changes-requested') throw Error('Unknown review status')
    w.live = reading([row(w.journey().steps[0]!.refs[0]!, { state: 'open', review })])
  })
  define('the change card shows {string} because {string}', (w, stage, explanation) => {
    const html = firstCard(w)
    expect(html).toContain(`title="${explanation}">${stage}</span>`)
  })
  define('the tracker reports the first issue closed', w => {
    const ref = w.journey().steps[0]!.refs[0]!
    w.live = reading([row(ref, { state: 'closed', title: 'Card payment', url })])
    const html = firstCard(w)
    expect(html).toContain('Card payment')
    expect(html.toLowerCase()).toContain('closed')
    expect(html).toContain(url)
  })
  define('the person follows its card', async w => {
    const { stateOf } = await import('../src/live/lookup.ts')
    await handLink(stateOf(w.live, 'gh#2')!.url!, async address => {
      w.viewer.push(address)
      return { outcome: 'shown', why: '' }
    }, () => { throw Error('Unexpected tab') })
  })
  define('the viewer gets the issue URL without a new tab', w => { expect(w.viewer).toEqual([url]) })
  define('the person picks Charge, picks every step and clears', async w => {
    w.calls = await onPage(w, () => {
      page.pick(w.journey().steps[0]!.refs)
      page.pick(w.journey().steps.flatMap(s => s.refs))
      page.clearPick()
    })
  })
  define('the canvas receives one issue, both and none', w => {
    expect(w.calls).toEqual([['gh#2'], ['gh#2', 'gh#3'], []].map(refs => ['selection.set', { refs }]))
  })
  define('the person presses Start on Charge', async w => {
    w.calls = await onPage(w, async () => {
      const post = spyOn(api, 'post').mockImplementation(<T,>(path: string, body: Record<string, unknown>) => w.press(path, body) as Promise<T>)
      try {
        await new Promise<void>((done, fail) => {
          const stop = page.subscribe(() => {
            if (page.startAnswer(0)) {
              stop()
              done()
            }
          })
          const why = page.startStep(0)
          if (why) { stop(); fail(Error(why)) }
        })
        w.said = page.startAnswer(0)!
      } finally {
        post.mockRestore()
      }
    })
  })
  define('the host gets the brief for Card and the page leaves the choice to the person', w => {
    expect(w.calls[0]).toMatchObject([CALL_SERVICE, { op: 'start', body: { space: ['checkout', 'card'], brief: expect.stringContaining('gh#2') } }])
    expect(w.said).toContain('the choice there is yours')
  })
  define('the person opens the sections of Charge', w => {
    w.sections = MANIFEST.sections!.map(s => sectionOf(s.view.replace('{epic}', 'checkout').replace('{step}', first(w)).slice(s.view.indexOf('?'))))
  })
  define('actions, turn, outcomes and links address Charge', w => {
    expect(w.sections).toEqual((['actions','whose-turn','done-when','links'] as const).map(id => ({ id, epic: 'checkout', step: first(w) })))
  })
  define('the person marks it a duplicate of {string}', async (w, target) => {
    w.calls = await onPage(w, () => page.markDisposition('gh#2', 'duplicate', String(target)))
  })
  define('the card explains that it duplicates {string}', (w, target) => {
    expect(w.calls[0]?.[0]).toBe('disposition.set')
    const marks = [dispositionSchema.parse(w.calls[0]?.[1])]
    const html = renderToStaticMarkup(<ReadingProvider value={{ live: w.live, marks, journey: w.journey() }}><Card refName="gh#2" /></ReadingProvider>)
    expect(html).toContain('duplicate of ' + target)
  })
})

export const conversationSteps = defineSteps<JourneysWorld>(define => {
  define('the step conversation links and unlinks a change, notes progress, ticks Paid and creates a follow-up', async w => {
    const edits: [CallerToolName, Record<string, unknown>][] = [
      ['link_ref', { ref: 'gh#9' }], ['unlink_ref', { ref: 'gh#9' }], ['add_note', { text: 'Checked' }],
      ['tick_done_when', { id: outcomesOf(w.journey().steps[0])[0]!.id }], ['create_step', { title: 'Receipt' }],
    ]
    for (const [tool, args] of edits) {
      const result = await own(w, tool, args)
      w.edits.push(result.content[0]!.text)
      await w.read('Checkout')
      if (tool === 'link_ref') expect(w.journey().steps[0]!.refs).toContain('gh#9')
      if (tool === 'unlink_ref') expect(w.journey().steps[0]!.refs).not.toContain('gh#9')
    }
  })
  define('each edit offers Take back and the follow-up appears', w => {
    for (const text of w.edits) expect(text).toContain('take it back')
    expect(w.journey().steps.at(-1)?.title).toBe('Receipt')
  })
  define('the step conversation reports completion', async w => {
    const result = await own(w, 'im_done', { line: 'Paid by card' })
    expect(result.content[0]!.text).toContain('Asked the person')
  })
  define('the Inbox asks about Charge', w => {
    expect(askItems(asksOf(w.dir))[0]?.label).toContain('Charge')
  })
  define('the person answers {string}', async (w, answer) => {
    const result = await w.press('/api/ask/' + answer, { ask: asksOf(w.dir)[0]!.id })
    expect(result.ok).toBe(true)
    expect(asksOf(w.dir)).toHaveLength(0)
    await w.read('Checkout')
  })
})
