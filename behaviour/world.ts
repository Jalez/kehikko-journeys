import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { KEHIKOT_DIR, spacesCreateResult } from 'kehikot-module-protocol'
import { projectOnTree } from 'kehikot-module-protocol/serve'
import { fakeKehikot, type FakeKehikot } from 'kehikot-module-protocol/testing'
import type { GherkinWorld } from 'kehikot-module-protocol/testing/gherkin'

import { MANIFEST, TICKET, answer, writeTicketFor } from '../doors.ts'
import { listen, pointerKey, type Pointing } from '../pointing.ts'
import { footerItems, type FooterState } from '../src/footer.ts'
import { gatesOf } from '../src/gates.ts'
import type { JourneyView, SubtreeView } from '../src/kinds.ts'
import { lifeBadge } from '../src/life.ts'
import { standAloneSpace } from '../src/part.ts'
import { doneOf, nextStep, treeOf } from '../src/tree.ts'

/**
 * The world of one scenario: the real Journeys in-process, in a temporary project on the tree of spaces, against the
 * protocol's stand-in Kehikot (`fakeKehikot`, held to Journeys' manifest as Kehikot holds it).
 *
 * The door is the module's `answer` (`doors.ts`), called as the host relays an agent's MCP call, with the
 * conversation's place token; it asks the stand-in over HTTP, which `install` points it at. The page is what the
 * page does over its own routes: it reads `/api/journey`, `/api/subtree` and `/api/kinds`, writes with the process
 * ticket in the header and the project's write ticket in the body, as `src/store/api.ts` sends them, follows the
 * pointer as its stream does (`pointing.ts`), and says what it shows with its own rules (`src/life.ts`,
 * `src/tree.ts`, `src/gates.ts`, `src/footer.ts`).
 */

/** The place token of the agent's conversation, as the host hands it to the door. */
export const AGENT_TOKEN = 'agent-conversation-token-0000000000000000001'
export const AGENT = { module: 'kehikot.claude', name: 'Claude' }

export class JourneysWorld implements GherkinWorld {
  live: import('../src/kinds.ts').Live | null = null
  viewer: string[] = []
  edits: string[] = []
  calls: unknown[][] = []
  sections: (import('../src/section.ts').Shown | null)[] = []
  readonly dir: string
  readonly host: FakeKehikot
  private restore: (() => void) | null = null
  /** What the agent was told by the door last. */
  readonly skills = new Map<string, string>()
  told: { text: string; failed: boolean } | null = null
  /** The journey the page has open, its key (`''` for Root), as the page last read it, or why it could not. */
  open: { key: string; journey: JourneyView | null; error: string } | null = null
  /** The line the page shows after a press, or the refusal it was given. */
  said = ''
  refused = ''
  /** The change the page's last press made, which its Take back names. */
  change: string | null = null
  /** What the page's stream on the open journey was told of the pointer, last. */
  pointing: Pointing | null = null
  private stopListening: (() => void) | null = null
  /** The key of every space made, Root's included. */
  private readonly spaces = new Set([''])

  constructor() {
    this.dir = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-journeys-behaviour-')))
    /* A project Kehikot has moved to the tree of spaces: its record of Root, as the host writes it. */
    mkdirSync(join(this.dir, KEHIKOT_DIR, 'modules', 'host'), { recursive: true })
    writeFileSync(join(this.dir, KEHIKOT_DIR, 'modules', 'host', 'space.json'), '{}')
    this.host = fakeKehikot({ project: this.dir, projectName: 'Shop', projectId: 'shop-0001', modules: [MANIFEST] })
  }

  async start(): Promise<this> {
    this.restore = await this.host.install()
    return this
  }

  /* ---------------------------------------------------------------- the spaces */

  /** A project Kehikot has not moved to the tree of spaces yet: no record of Root, so journeys are kept the flat way. */
  flat(): void {
    rmSync(join(this.dir, KEHIKOT_DIR, 'modules', 'host', 'space.json'))
  }

  /**
   * A sub-space, as Kehikot makes one: on its tree and with its folder in the project. `id`: the id Kehikot gave it,
   * where that is not the stand-in's spelling of the name.
   */
  addSpace(parent: readonly string[], name: string, id?: string): void {
    const added = this.host.add([...parent], name)
    if (id) this.host.node(added)!.id = id
    const path = [...parent, id ?? added.at(-1)!]
    this.spaces.add(path.join('/'))
    mkdirSync(join(this.dir, KEHIKOT_DIR, ...path.flatMap((id) => ['spaces', id])), { recursive: true })
  }

  /** A space's path of ids, by its name; `Root` is `[]`. */
  path(name: string): string[] {
    return name === 'Root' ? [] : this.host.pathOf(name)
  }

  key(name: string): string {
    return this.path(name).join('/')
  }

  /** A step's id: the id of the sub-space it is the step of. */
  id(name: string): string {
    return this.host.pathOf(name).at(-1)!
  }

  /* ---------------------------------------------------------------- the door */

  /** One tool call, as the host relays it: the project, the agent's place token unless `token` is null. */
  async call(tool: string, args: Record<string, unknown>, token: string | null = AGENT_TOKEN): Promise<void> {
    const query = new URLSearchParams(token ? { 'kehikot-place': token } : {})
    const said = await answer('POST', '/mcp', query, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { project: this.dir, ...args } } }, null)
    const result = (said?.body as { result?: { content?: { text: string }[]; isError?: boolean } } | null)?.result
    this.told = { text: result?.content?.map((one) => one.text).join('\n') ?? '', failed: result?.isError === true }
  }

  /** A call in a space, named; what a setup step writes with, and fails on a refusal. */
  async write(tool: string, space: string, args: Record<string, unknown>): Promise<string> {
    await this.call(tool, { space: this.path(space), ...args })
    const text = this.told?.text ?? ''
    if (this.told?.failed || /^(no journey|no host|this project does not|nothing was|that )/i.test(text)) throw new Error(`${tool} was refused: ${text}`)
    return text
  }

  /* ---------------------------------------------------------------- the page */

  async read(space: string): Promise<void> {
    await this.readKey(this.key(space))
  }

  /** The page opens a journey by its key: a space's path joined with `/`, or the slug of a step that stands alone. */
  async readKey(key: string): Promise<void> {
    const reply = await answer('GET', '/api/journey', new URLSearchParams({ project: this.dir, slug: key }), null, null)
    const body = reply?.body as { ok: boolean; journey?: JourneyView; error?: string }
    this.open = { key, journey: body.ok ? body.journey! : null, error: body.ok ? '' : (body.error ?? '') }
    this.stopListening?.()
    this.stopListening = listen(pointerKey(this.dir, key), (event) => {
      this.pointing = event.pointing
    })
  }

  journey(): JourneyView {
    if (!this.open?.journey) throw new Error(`the page has no journey open${this.open?.error ? `: ${this.open.error}` : ''}`)
    return this.open.journey
  }

  /** A write from the page: the process ticket in the header, the project and its write ticket in the body. */
  async press(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const ticket = writeTicketFor(this.dir)
    const reply = await answer('POST', path, new URLSearchParams(), { project: this.dir, ...body, ticket }, TICKET)
    const said = (reply?.body ?? {}) as Record<string, unknown>
    this.said = said.ok ? String(said.said ?? '') : ''
    this.refused = said.ok ? '' : String(said.error ?? '')
    const change = said.change as { id?: string } | string | undefined
    if (said.ok && change) this.change = typeof change === 'string' ? change : (change.id ?? null)
    if (said.ok && said.journey && this.open) this.open = { ...this.open, journey: said.journey as JourneyView }
    return said
  }

  /**
   * Stand alone, as `moveOutStep` in `src/journeys.ts` does it: on the tree of spaces the page first asks Kehikot for a
   * space of the step's own at Root (`spaces.create`, on the person's press, with what `standAloneSpace` says), then
   * moves the step into it, under the id Kehikot gave it.
   */
  async standAlone(title: string): Promise<void> {
    if (!projectOnTree(this.dir)) return this.pressStep('/api/step/move-out', title, { alone: true })
    const made = await this.made(standAloneSpace(title))
    await this.pressStep('/api/step/move-out', title, { alone: true, into: made.join('/') })
  }

  /**
   * A space at Root an agent has Kehikot make, with the kehikko door's edit_space: the same create, which the stand-in
   * answers as `spaces.create` (the id Kehikot's own; a summary, as every new space has one).
   */
  createSpace(name: string): Promise<string[]> {
    return this.made({ space: [], name, summary: `Where ${name} stands on its own` })
  }

  /** The stand-in Kehikot's `spaces.create`: the path of the space it made, or why it would not. */
  private async made(asked: { space: string[]; name: string; summary: string }): Promise<string[]> {
    const said = spacesCreateResult.parse(await this.host.request('spaces.create', asked))
    if (said.outcome !== 'changed' || !said.space) throw new Error(`Kehikot declined: ${said.why}`)
    /* Its folder, as Kehikot makes it with the space. */
    this.spaces.add(said.space.join('/'))
    mkdirSync(join(this.dir, KEHIKOT_DIR, ...said.space.flatMap((id) => ['spaces', id])), { recursive: true })
    return said.space
  }

  /** A press on the open journey, about one of its steps. */
  async pressStep(path: string, step: string, more: Record<string, unknown> = {}): Promise<void> {
    await this.press(path, { slug: this.journey().slug, ...this.where(step), ...more })
    if (this.refused) throw new Error(`the page was refused: ${this.refused}`)
  }

  /** A step of the open journey, by its title: its id where it has one, else its position. */
  where(title: string): { step: string } | { position: number } {
    const at = this.journey().steps.findIndex((one) => one.title === title)
    if (at < 0) throw new Error(`the journey has no step "${title}"; it has ${this.journey().steps.map((one) => `"${one.title}"`).join(', ')}`)
    const part = this.journey().steps[at]!.part
    return part ? { step: part } : { position: at + 1 }
  }

  /** The steps as the page lists them: number, title, references, and the word beside a closed or set-aside one. */
  steps(): string {
    return this.journey()
      .steps.map((step, n) => {
        const badge = lifeBadge(step)
        return `${n + 1}. ${step.title}${step.refs.length ? ` · ${step.refs.join(', ')}` : ''}${badge ? ` (${badge.word})` : ''}`
      })
      .join('; ')
  }

  /** The footer, as `footState` in `src/journeys.ts` builds it, with no tracker read yet: nothing is done by its issue. */
  footer(): string {
    const journey = this.journey()
    const leaves = treeOf(journey.steps).filter((node) => node.leaf)
    const done = doneOf(journey.steps, () => false)
    const next = nextStep(journey.steps, () => false, gatesOf(journey), journey.blockedBy)
    const state: FooterState = {
      status: null,
      progress: journey.steps.length
        ? {
            done: leaves.filter((node) => done.get(node.id)).length,
            total: leaves.length,
            blocked: next.gated.length,
            next: next.node ? { position: next.node.position, title: next.node.title } : null,
            why: next.why,
          }
        : null,
      pointed: this.pointing ? { step: this.pointing.step, title: journey.steps[this.pointing.step - 1]?.title ?? '', say: this.pointing.say } : null,
      picked: 0,
    }
    return footerItems(state)
      .flatMap((item) => (item.kind === 'text' ? [item.text] : []))
      .join(' | ')
  }

  /** The slug of the journey a step was moved out to stand alone in: the one journey no space of the tree is. */
  async alone(): Promise<string> {
    const reply = await answer('GET', '/api/journeys', new URLSearchParams({ project: this.dir }), null, null)
    const found = ((reply?.body as { journeys?: { slug: string }[] }).journeys ?? []).filter((one) => !this.spaces.has(one.slug))
    if (found.length !== 1) throw new Error(`the journeys that are no space: ${found.map((one) => one.slug).join(', ') || 'none'}`)
    return found[0]!.slug
  }

  async subtree(space: string): Promise<SubtreeView> {
    const reply = await answer('GET', '/api/subtree', new URLSearchParams({ project: this.dir, space: this.key(space) }), null, null)
    const body = reply?.body as { ok: boolean; subtree?: SubtreeView; error?: string }
    if (!body.ok) throw new Error(`the page could not read the subtree: ${body.error}`)
    return body.subtree!
  }

  async kinds(): Promise<{ kinds: { id: string; name: string; words: string; doneWhen: string[] }[]; changes: { id: string }[] }> {
    const reply = await answer('GET', '/api/kinds', new URLSearchParams({ project: this.dir }), null, null)
    return reply?.body as never
  }

  async end(): Promise<void> {
    this.stopListening?.()
    this.restore?.()
    await this.host.close()
    rmSync(this.dir, { recursive: true, force: true })
  }
}
