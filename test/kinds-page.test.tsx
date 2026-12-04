import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { mailbox } from 'kehikot-module-protocol/client'

import { App } from '../src/app.tsx'
import { SHIPPED_KINDS, editKinds, type KindEdit, type WorkKind } from '../src/workKinds.ts'

import { scrolls, settle, started, store, stubHost, type Wire } from './host.ts'

/** Settings › Kinds on the page (#75), and a Start that tells a step's conversation its kind. */

const STEPS = [
  { title: 'One', body: 'Do it', refs: ['gh#1'], notes: [], part: 'one', kind: 'review' },
  { title: 'Two', body: '', refs: ['gh#3'], notes: [], part: 'two' },
]

let wire: Wire
let projects = 0
let table: WorkKind[] = []
let kept = false
const asked: { path: string; body: Record<string, unknown> }[] = []
let stubbed: typeof fetch

/* The kinds' doors, stood in over the shared store: the table, its edits and their Take back, and the epic's kind. */
beforeAll(async () => {
  wire = await started()
  stubbed = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const path = new URL(url, 'http://x').pathname
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
    if (path === '/api/kinds' && (init?.method ?? 'GET') === 'GET') return json({ ok: true, kinds: table, kept, trouble: null, changes: [] })
    if (path === '/api/kinds' || path === '/api/kinds/take-back' || path === '/api/journey/kind') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      asked.push({ path, body })
      if (path === '/api/journey/kind') {
        store.journey = { ...store.journey, kind: body.kind, keeps: body.keeps } as unknown as typeof store.journey
        return json({ ok: true, journey: { ...store.journey, listed: null, workKinds: table }, said: 'Kept this epic’s kind of work.' })
      }
      if (path === '/api/kinds/take-back') {
        table = [...SHIPPED_KINDS]
        return json({ ok: true, kinds: table, said: 'Took back: it.', changes: [] })
      }
      const out = editKinds(table, body.edit as KindEdit)
      if (!out.ok) return json({ ok: false, error: out.error })
      table = out.kinds
      kept = true
      return json({ ok: true, kinds: table, said: out.said, changes: [], change: { id: 'c1', kind: 'kinds', by: 'person', at: '2026-12-04T10:00:00.000Z', said: `You: ${out.said}`, seen: true } })
    }
    return stubbed(input, init)
  }) as typeof fetch
})
beforeEach(() => {
  store.reset()
  asked.length = 0
  table = [...SHIPPED_KINDS]
  kept = false
  store.journey = { ...store.journey, steps: STEPS, workKinds: table } as unknown as typeof store.journey
})
afterEach(async () => {
  await settle()
  cleanup()
  document.body.innerHTML = ''
  mailbox.forget?.()
})
afterAll(() => {
  globalThis.fetch = stubbed
  store.reset()
})

async function framed() {
  const host = stubHost({ answers: ['services.call', 'selection.set', 'content.changed', 'tracker.get'] })
  render(<App />)
  projects += 1
  host.greet([], { projectPath: `/Users/somebody/Projects/kinds-${projects}` })
  await settle()
  await settle()
  return host
}

const press = async (one: Element | null | undefined) => {
  if (!one) throw new Error('nothing to press')
  fireEvent.click(one)
  await settle()
  await settle()
}
const button = (text: string) => [...document.querySelectorAll('button')].find((one) => one.textContent === text || one.getAttribute('aria-label') === text) ?? null

describe('Settings › Kinds', () => {
  test('folded until asked for; then the four shipped, said to be untouched until edited; nothing scrolls', async () => {
    await framed()
    scrolls.reset()
    expect(document.querySelector('[data-kinds]')).toBeNull()
    await press(document.querySelector('[data-settings-open]'))
    expect([...document.querySelectorAll('[data-kind]')].map((one) => one.getAttribute('data-kind'))).toEqual(['development', 'review', 'ci-fix', 'investigation'])
    expect(document.querySelector('[data-kinds]')!.textContent).toContain('nothing changes until you edit one')
    expect(scrolls.count()).toBe(0)
    await press(document.querySelector('[data-settings-open]'))
    expect(document.querySelector('[data-kinds]')).toBeNull()
  })

  test('add a kind: the edit is sent, the table is what came back, and its Take back is offered', async () => {
    await framed()
    await press(document.querySelector('[data-settings-open]'))
    await press(document.querySelector('[data-kind-add]'))
    const form = document.querySelector('[data-kind-form="new"]') as HTMLFormElement
    fireEvent.change(form.querySelector('input')!, { target: { value: 'Docs' } })
    const [words, done] = [...form.querySelectorAll('textarea')]
    fireEvent.change(words!, { target: { value: 'Write it down plainly.' } })
    fireEvent.change(done!, { target: { value: 'It is published\n\nIt is linked' } })
    fireEvent.submit(form)
    await settle()
    await settle()
    expect(asked[0]).toEqual({ path: '/api/kinds', body: expect.objectContaining({ edit: { set: { name: 'Docs', words: 'Write it down plainly.', doneWhen: ['It is published', 'It is linked'] } } }) as never })
    expect(document.querySelector('[data-kind="docs"]')).not.toBeNull()
    expect(document.querySelector('[data-kind-form]')).toBeNull()
    expect(document.querySelector('[data-kinds]')!.textContent).not.toContain('nothing changes until you edit one')
    await press(button('Take back'))
    expect(asked[1]).toEqual({ path: '/api/kinds/take-back', body: expect.objectContaining({ change: 'c1' }) as never })
    expect(document.querySelector('[data-kind="docs"]')).toBeNull()
  })

  test('remove and move are one press each', async () => {
    await framed()
    await press(document.querySelector('[data-settings-open]'))
    await press(button('Remove CI fix'))
    await press(button('Move Investigation up'))
    expect(asked.map((one) => one.body.edit)).toEqual([{ remove: 'ci-fix' }, { move: 'investigation', by: -1 }])
    expect([...document.querySelectorAll('[data-kind]')].map((one) => one.getAttribute('data-kind'))).toEqual(['development', 'investigation', 'review'])
  })

  test('the epic’s kind and what every step keeps to', async () => {
    await framed()
    await press(document.querySelector('[data-settings-open]'))
    const form = document.querySelector('[data-epic-kind]') as HTMLFormElement
    fireEvent.change(form.querySelector('select')!, { target: { value: 'review' } })
    fireEvent.change(form.querySelector('textarea')!, { target: { value: 'Only Maria’s merge requests.' } })
    fireEvent.submit(form)
    await settle()
    await settle()
    expect(asked[0]).toEqual({ path: '/api/journey/kind', body: expect.objectContaining({ slug: 'probe', kind: 'review', keeps: 'Only Maria’s merge requests.' }) as never })
    expect(wire.getSnapshot().journey?.kind).toBe('review')
  })
})

describe('Start tells the step’s conversation its kind', () => {
  test('the kind’s words and Done when are in what the host is asked to start, and an edit is told at once', async () => {
    const host = await framed()
    await press(document.querySelector('[data-start="1"]'))
    const brief = (host.asked('services.call').at(-1)!.params as { body: { brief: string } }).body.brief
    expect(brief).toContain('> Review the change the step names.')
    expect(brief).toContain('> [ ] The review is left on the change')
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
    await settle()
    await press(document.querySelector('[data-settings-open]'))
    await press(button('Edit Review'))
    const form = document.querySelector('[data-kind-form="review"]') as HTMLFormElement
    fireEvent.change(form.querySelectorAll('textarea')[0]!, { target: { value: 'Our own way.' } })
    fireEvent.submit(form)
    await settle()
    await settle()
    await press(document.querySelector('[data-start="1"]'))
    expect((host.asked('services.call').at(-1)!.params as { body: { brief: string } }).body.brief).toContain('> Our own way.')
    /* Answered, so no ask is left in flight for the next file's page. */
    host.answer('services.call', { outcome: 'asked', why: '', answer: null })
    await settle()
  })
})
