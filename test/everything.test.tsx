import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { cleanup, render } from '@testing-library/react'
import { mailbox, resetServerStanding } from 'kehikot-module-protocol/client'

import { App, coverOf } from '../src/app.tsx'
import { EVERYTHING_SAID } from '../src/view/everything.tsx'
import { ID } from '../manifest.ts'
import { PROJECT, settle, started, store, stubHost, type Wire } from './host.ts'

/**
 * The page is one recursive view of the space the canvas stands in: its own journey (editable), then every space
 * under it with its journey, nested like the tree (read-only). "All spaces" in the host is Root, whose subtree is
 * the whole project. The same at every depth.
 */
let wire: Wire

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false

beforeAll(async () => {
  wire = await started()
})

afterEach(() => {
  cleanup()
  mailbox.forget?.()
  document.body.innerHTML = ''
  store.reset()
  resetServerStanding()
})

describe('the cover', () => {
  test('Root is a space like any other: no cover for it, the cover only when nothing is open', () => {
    const standing = { where: 'hosted' as const, projectPath: PROJECT, epic: null, trouble: null }
    expect(coverOf(standing, 'up')).toBe('no-epic')
    expect(coverOf({ ...standing, epic: '' }, 'up')).toBeNull()
  })
})

describe('the page on Root ("All spaces")', () => {
  test('stands in Root and lists every journey under it, nested and read-only, and stands in a space again when one is picked', async () => {
    const projectPath = `${PROJECT}-all`
    const host = stubHost()
    host.greet([], { projectPath, epic: null, scope: 'project' })
    await settle()
    await settle()
    render(<App />)
    await settle()
    expect(wire.getSnapshot().epic).toBe('')
    expect(document.querySelector('[data-cover]')).toBeNull()
    expect(document.body.textContent).toContain(EVERYTHING_SAID)
    const space = document.querySelector('[data-everything] article[data-space="probe"]')
    expect(space?.getAttribute('data-depth')).toBe('1')
    expect(space?.querySelector('h2')?.textContent).toContain('A journey')
    expect([...(space?.querySelectorAll('[data-step]') ?? [])].map((one) => one.textContent)).toEqual(['1.One gh#1 gh#2', '2.Two gh#3'])
    /* Read-only: nothing under the open space is pressed. */
    expect(document.querySelectorAll('[data-everything] button')).toHaveLength(0)

    host.context([], 'probe', { projectPath, scope: 'epic' })
    await settle()
    await settle()
    expect(wire.getSnapshot().epic).toBe('probe')
    /* The probe's space holds no space under it: nothing is listed below its journey. */
    expect(document.querySelector('[data-everything]')).toBeNull()
    expect(document.querySelector('article h2')?.textContent).toBe('A journey')
  })

  test('from no space to Root reads its subtree, though no journey moved', async () => {
    const projectPath = `${PROJECT}-from-none`
    const host = stubHost()
    host.greet([], { projectPath, epic: null })
    await settle()
    await settle()
    expect(wire.getSnapshot().subtree).toBeNull()
    host.context([], null as never, { projectPath, epic: null, scope: 'project' })
    await settle()
    await settle()
    expect(wire.getSnapshot().subtree?.children.map((one) => one.ids.join('/'))).toEqual(['probe'])
  })

  test('contexts and changes while the subtree is being read read it once more, not once each (#548)', async () => {
    const projectPath = `${PROJECT}-storm`
    store.others = Array.from({ length: 7 }, (_, n) => ({ slug: `other-${n}`, title: `Other ${n}` }))
    const host = stubHost()
    host.greet([], { projectPath, epic: null, scope: 'project', content: [] })
    await settle()
    const before = store.asked.filter((line) => line.includes('/api/subtree')).length
    for (let n = 0; n < 10; n += 1) {
      const at = new Date(Date.UTC(2026, 11, 8, 12, 0, n)).toISOString()
      host.context([], null as never, { projectPath, epic: null, scope: 'project', content: [{ source: n % 2 ? ID : 'step-status', epic: null, at }] })
      await settle()
    }
    await settle()
    await settle()
    expect(store.asked.filter((line) => line.includes('/api/subtree')).length - before).toBeLessThanOrEqual(11)
    expect(wire.getSnapshot().subtree?.children.length).toBeGreaterThan(0)
  })
})
