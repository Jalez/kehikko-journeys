import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { cleanup, render } from '@testing-library/react'
import { MESSAGE, PROTOCOL } from 'kehikot-module-protocol'
import { mailbox } from 'kehikot-module-protocol/client'

import { ID } from '../manifest.ts'
import { App } from '../src/app.tsx'

import { JOURNEY, scrolls, settle, started, store, stubHost } from './host.ts'

/**
 * "Journey sometimes still shows a blank screen that only goes away when user scrolls inside the journey module."
 *
 * Nothing on this page is drawn on a scroll: no windowed list, no observer or visible gate, no lazy part. These
 * cases hold it to that through what a container goes through — shown first at nothing and then grown, hidden and
 * shown, switched to another space while scrolled down, and its journey growing or shrinking while scrolled — with
 * no scroll event anywhere, and to never scrolling itself in answer to being shown or resized (the page once
 * nudged its own scroll a pixel and back on a timer after every show; see `visual/blank.mjs` for the same cases
 * photographed in WebKit from the host's side).
 */

let projects = 0
const box = () => document.scrollingElement ?? document.documentElement
const text = () => document.body.textContent ?? ''
/** Past every moment the page could have scheduled a nudge for after it was shown (it once ran at 100 and 500 ms). */
const quiet = () => new Promise((done) => setTimeout(done, 700))

/** Count every scroll the page writes, and every scroll event; the person's own is the only one there may be. */
function watchScroll() {
  let writes = 0
  let events = 0
  const element = box()
  const own = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => own.get!.call(element),
    set: (value: number) => {
      writes += 1
      own.set!.call(element, value)
    },
  })
  const heard = () => {
    events += 1
  }
  window.addEventListener('scroll', heard, true)
  /* And the root's inline style: a page that flicks its opacity to make itself repaint is the same nudge. */
  const styled: string[] = []
  const styles = new MutationObserver(() => styled.push(document.documentElement.getAttribute('style') ?? ''))
  styles.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
  scrolls.reset()
  return {
    styled: () => styled,
    /** The person's scroll: written past the counter, as a wheel would. */
    personTo: (top: number) => own.set!.call(element, top),
    writes: () => writes,
    events: () => events,
    stop: () => {
      styles.disconnect()
      delete (element as { scrollTop?: number }).scrollTop
      window.removeEventListener('scroll', heard, true)
    },
  }
}

async function greeted(visible: boolean) {
  const host = stubHost()
  projects += 1
  const projectPath = `/Users/somebody/Projects/unscrolled-${projects}`
  host.post({
    type: MESSAGE.HELLO,
    protocol: PROTOCOL,
    session: 's',
    context: { epic: 'probe', project: `unscrolled-${projects}`, projectPath, theme: 'dark', selection: [], filters: {}, content: [] },
    state: null,
  })
  if (!visible) host.post({ type: MESSAGE.VISIBLE, protocol: PROTOCOL, visible: false })
  await settle()
  return { host, projectPath }
}

const shown = (host: ReturnType<typeof stubHost>, visible: boolean) => host.post({ type: MESSAGE.VISIBLE, protocol: PROTOCOL, visible })

describe('drawn whole without a scroll', () => {
  beforeAll(async () => {
    await started()
  })
  afterEach(() => {
    cleanup()
    mailbox.forget?.()
    document.body.innerHTML = ''
    store.reset()
  })

  test('mounted at nothing and hidden, then grown and shown: the journey is there, and the page does not scroll itself', async () => {
    const { host } = await greeted(false)
    const watched = watchScroll()
    try {
      render(<App />)
      await settle()
      expect(text()).toContain('One')
      expect(text()).toContain('Two')
      /* Nothing on the page is held back behind the cover's wrapper once a journey is open. */
      expect(document.querySelector('[data-kehikot-page] > div[hidden]')).toBeNull()
      shown(host, true)
      window.dispatchEvent(new Event('resize'))
      await quiet()
      expect(text()).toContain('Two')
      expect(watched.styled()).toEqual([])
      expect(watched.writes()).toBe(0)
      expect(scrolls.count()).toBe(0)
      expect(watched.events()).toBe(0)
    } finally {
      watched.stop()
    }
  })

  test('hidden and shown again, on another kehikko or folded: still drawn, and left where the person had it', async () => {
    const { host } = await greeted(true)
    const watched = watchScroll()
    try {
      render(<App />)
      await settle()
      watched.personTo(120)
      shown(host, false)
      await settle()
      shown(host, true)
      document.dispatchEvent(new Event('visibilitychange'))
      await quiet()
      expect(text()).toContain('One')
      expect(box().scrollTop).toBe(120)
      expect(watched.styled()).toEqual([])
      expect(watched.writes()).toBe(0)
      expect(scrolls.count()).toBe(0)
    } finally {
      watched.stop()
    }
  })

  test('switched to another space while scrolled down: the other journey is drawn without a scroll', async () => {
    const { host, projectPath } = await greeted(true)
    const watched = watchScroll()
    try {
      render(<App />)
      await settle()
      expect(text()).toContain('One')
      watched.personTo(900)
      store.others = [{ slug: 'other', title: 'Another journey' }]
      store.journey = { ...JOURNEY, slug: 'other', title: 'Another journey', steps: [{ title: 'Three', body: '', refs: [], notes: [] }] }
      host.context([], 'other', { projectPath })
      await settle()
      await settle()
      expect(text()).toContain('Three')
      expect(text()).not.toContain('Two')
      expect(watched.events()).toBe(0)
      expect(scrolls.count()).toBe(0)
    } finally {
      watched.stop()
    }
  })

  test('its journey grows and shrinks while scrolled: every step it has is drawn without a scroll', async () => {
    const { host, projectPath } = await greeted(true)
    const watched = watchScroll()
    try {
      render(<App />)
      await settle()
      watched.personTo(600)
      const many = Array.from({ length: 30 }, (_, i) => ({ title: `Step number ${i + 1}`, body: '', refs: [], notes: [] }))
      store.journey = { ...JOURNEY, steps: many }
      /* Changed by somebody else, as a host says it (`context.content`). */
      host.context([], 'probe', { projectPath, content: [{ source: ID, epic: 'probe', at: '2026-12-10T10:00:00.000Z' }] })
      await settle()
      await settle()
      expect(text()).toContain('Step number 30')
      store.journey = { ...JOURNEY, steps: many.slice(0, 1) }
      host.context([], 'probe', { projectPath, content: [{ source: ID, epic: 'probe', at: '2026-12-10T10:01:00.000Z' }] })
      await settle()
      await settle()
      expect(text()).toContain('Step number 1')
      expect(text()).not.toContain('Step number 2')
      expect(watched.events()).toBe(0)
      expect(watched.writes()).toBe(0)
      expect(scrolls.count()).toBe(0)
    } finally {
      watched.stop()
    }
  })
})
