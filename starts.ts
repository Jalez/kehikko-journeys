import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { AGENT_TASKS, LIMITS, SERVICE_CALL_SAYS, callDeclined, callUnavailable, serviceCalled, type ServicesCallResult } from 'kehikot-module-protocol'
import { askHost } from 'kehikot-module-protocol/serve'

import { ID } from './manifest.ts'
import { askedIn, type AskedCame, type AskedToStart } from './src/asked.ts'
import { escapes, folderOf, isSlug, makeDir, projectOf } from './store.ts'
import { isJourneyKey } from './spaces.ts'

/**
 * Starting a step, on the server: asking the host to have an agent started (`services.call`, protocol
 * 2.116.0) for the conversation that called `start_step`, and remembering that a step was asked to be
 * started.
 *
 * ## Who asks, and what this module says
 *
 * The host is asked about `agent.tasks.start` with the place token that came with the MCP call, and the
 * token is the whole of the authority: the project, the place, the folder and the agent are the host's.
 * This module sends a title and a brief and names no agent, because it knows none. How many, how often,
 * how deep, and whether at all are the host's limits and the person's setting; nothing here asks twice,
 * waits and asks again, or reads a no as anything but a no.
 *
 * The question names the project the step is in, so a conversation of another project is declined by the
 * host rather than having this project's step worked on somewhere else.
 *
 * ## What is kept
 *
 * `.kehikot/journeys/local/starts.json`: per epic and step id, the last time it was asked
 * (`src/asked.ts`). Apart from `journeys.json`, which a start does not touch: that a step was asked for is
 * not part of the plan. A file that cannot be read is left as it is, and nothing is kept in it.
 *
 * It is this computer's, as the conversations are, and is never committed even where `.kehikot` is shared:
 * the folder holds a `.gitignore` of `*`, which ignores the folder's whole contents and itself. It is
 * written BEFORE anything is kept, and where it cannot be, or says something else, nothing is kept. A
 * folder of its own, so that nothing is added to the folder a person shares.
 */

export const LOCAL_FOLDER = 'local'
export const STARTS_FILE = 'starts.json'
const STARTS_VERSION = 1
const IGNORE = '*\n'

/** Make the folder that is this computer's alone, ignored by git before anything is in it; or why not. */
export function localDir(root: string, module: string): { dir: string } | { why: string } {
  const dir = join(module, LOCAL_FOLDER)
  if (existsSync(dir)) {
    const out = escapes(root, dir)
    if (out) return { why: out }
  } else mkdirSync(dir)
  const ignore = join(dir, '.gitignore')
  if (!existsSync(ignore)) writeFileSync(ignore, IGNORE, { flag: 'wx' })
  const out = escapes(root, ignore)
  if (out) return { why: out }
  if (readFileSync(ignore, 'utf8') !== IGNORE) return { why: `${ignore} no longer keeps that folder out of git, so nothing is kept in it.` }
  return { dir }
}

type Kept = { whole: Record<string, unknown>; epics: Record<string, Record<string, unknown>> }
const objectOf = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null)

/** The file as it is: nothing when there is none, null when there is one that cannot be read. */
function kept(path: string): Kept | null {
  if (!existsSync(path)) return { whole: {}, epics: {} }
  try {
    const whole = objectOf(JSON.parse(readFileSync(path, 'utf8')))
    if (!whole) return null
    const epics: Kept['epics'] = {}
    for (const [slug, steps] of Object.entries(objectOf(whole.epics) ?? {})) if (objectOf(steps)) epics[slug] = objectOf(steps)!
    return { whole, epics }
  } catch {
    return null
  }
}

/** When each step of an epic was last asked to be started, by step id. Never throws and never writes. */
export function askedSteps(projectPath: string | null | undefined, slug: string): Record<string, AskedToStart> {
  const root = projectOf(projectPath)
  if (root === null || !isJourneyKey(slug)) return {}
  const dir = folderOf(root)
  if (dir === null) return {}
  const path = join(dir, LOCAL_FOLDER, STARTS_FILE)
  if (!existsSync(path) || escapes(root, path)) return {}
  const had = kept(path)
  if (!had || !Object.hasOwn(had.epics, slug)) return {}
  const out: Record<string, AskedToStart> = {}
  for (const [id, value] of Object.entries(had.epics[slug]!)) {
    const one = askedIn(value)
    if (one && isSlug(id)) out[id] = one
  }
  return out
}

/** Keep that a step was asked to be started, now. Null when it was kept, else the sentence saying why not. Never throws. */
export function keepAsked(projectPath: string | null | undefined, slug: string, step: string, by: AskedToStart['by'], came: AskedCame, now: Date = new Date()): string | null {
  const no = (why: string) => `That it was asked for could not be kept here: ${why}`
  try {
    if (!isJourneyKey(slug) || !isSlug(step)) return no('the step has no id of its own, being in no part.')
    const root = projectOf(projectPath)
    const made = makeDir(projectPath)
    if (made.trouble || made.dir === null || root === null) return no(made.trouble ?? 'no project is open.')
    const local = localDir(root, made.dir)
    if ('why' in local) return no(local.why)
    const path = join(local.dir, STARTS_FILE)
    const out = existsSync(path) ? escapes(root, path) : null
    if (out) return no(out)
    const had = kept(path)
    if (!had) return no(`${path} could not be read, and is left as it is.`)
    const entry: AskedToStart = { at: now.toISOString(), by, came }
    const epics = { ...had.epics, [slug]: { ...(Object.hasOwn(had.epics, slug) ? had.epics[slug] : {}), [step]: entry } }
    const temporary = `${path}.${process.pid}.tmp`
    rmSync(temporary, { force: true })
    writeFileSync(temporary, `${JSON.stringify({ ...had.whole, version: STARTS_VERSION, epics }, null, 2)}\n`, { flag: 'wx' })
    renameSync(temporary, path)
    return null
  } catch (error) {
    return no(error instanceof Error ? error.message : String(error))
  }
}

/** What a start says: a title, a brief and (protocol 2.138.0) the space it is for — the step's own — which the host records as the conversation's own and starts it in. */
export type StartBody = { title: string; brief: string; space?: string[] }

export interface StartAsk {
  /** Ask the host, for the conversation the token names, about the project the step is in. */
  ask: (project: string, token: string, body: StartBody) => Promise<ServicesCallResult>
}

/** How this server asks; a test stands another in. `callService` of the protocol, with the project named. */
export const START: StartAsk = {
  async ask(project, token, body) {
    const asked = await askHost('services.call', { service: AGENT_TASKS, op: 'start', body, token }, { module: ID, project, timeoutMs: LIMITS.SERVICE_CALL_MS })
    if (asked.ok) return serviceCalled(AGENT_TASKS, 'start', asked.data)
    return asked.refused === 'grant' ? callDeclined(asked.why) : callUnavailable(asked.why)
  },
}

/** Whether a call that came to nothing may have been done all the same: the protocol's three ways of not knowing. */
export const mayHaveStarted = (said: ServicesCallResult): boolean =>
  said.outcome === 'unavailable' && ([SERVICE_CALL_SAYS.late, SERVICE_CALL_SAYS.unreadable, SERVICE_CALL_SAYS.oversized] as readonly string[]).includes(said.why)

/** The steps being asked about now, so that the same one is not asked twice in one breath. */
const asking = new Set<string>()

/** Ask once for one step, and say what came of it in words. */
export async function askToStart(
  at: { project: string; slug: string; step: string; position: number; title: string },
  token: string,
  body: StartBody,
  ask: StartAsk = START,
): Promise<string> {
  const what = `step ${at.position} of ${at.slug}, “${at.title}”`
  const key = `${projectOf(at.project) ?? at.project}\u0000${at.slug}\u0000${at.step || `#${at.position}`}`
  if (asking.has(key)) return `Nothing was asked: ${what} is being asked for already. Its answer comes to the call that asked.`
  asking.add(key)
  try {
    const said = await ask.ask(at.project, token, body)
    const unkept = (came: AskedCame) => {
      const why = keepAsked(at.project, at.slug, at.step, 'agent', came)
      return why ? ` ${why}` : ''
    }
    if (said.outcome === 'answered') {
      const { outcome, why, pending } = (said.answer ?? {}) as { outcome?: string; why?: string; pending?: boolean }
      if (outcome === 'started') {
        return `An agent took ${what}${pending ? ', and is starting it now: that it took it does not say it started' : ''}. It is kept where your own conversation is. Do not ask again for it: the person sees the start in their Inbox, with Open.${unkept('accepted')}`
      }
      return `Not started: the agent would not take ${what}. ${why || 'It gave no reason.'}`
    }
    if (said.outcome === 'asked') return `Kehikot asked the person about ${what}. Nothing is started unless they say so.${unkept('dialog')}`
    if (said.outcome === 'declined') return `Not started: Kehikot declined ${what}. ${said.why}`
    if (mayHaveStarted(said)) return `It is not known whether ${what} was started. ${said.why} Do not ask again on your own: ask the person to look.${unkept('unknown')}`
    return `Not started: ${what} could not be asked for. ${said.why}`
  } finally {
    asking.delete(key)
  }
}
