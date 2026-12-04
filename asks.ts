import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { moduleDir } from 'kehikot-module-protocol'

import { closeStep, placesOf, type Lived } from './life.ts'
import { ID } from './manifest.ts'
import { LOCAL_FOLDER, localDir } from './starts.ts'
import { NOWHERE, escapes, held, journeyIn, makeDir, projectOf } from './store.ts'
import type { AskView } from './src/asks.ts'
import { planStepIds } from './src/part.ts'

/**
 * The asks of `im_done` (`stepTools.ts`): a step's own conversation saying the step is done, waiting for the
 * person's Close or Not yet. Kept in `.kehikot/journeys/local/asks.json` (this computer's, beside
 * `changes.json`, never committed), one per step: a second ask on a step replaces the first. The page reports
 * each as one Inbox item and draws Close and Not yet on the step (`src/asks.ts`); an answered ask is
 * forgotten at once, and the step's conversation is told what the person chose.
 */

export const ASKS_FILE = 'asks.json'
const ASKS_VERSION = 1

function askIn(value: unknown): AskView | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const one = value as Record<string, unknown>
  for (const key of ['id', 'at', 'slug', 'step', 'title', 'line']) if (typeof one[key] !== 'string') return null
  return {
    id: one.id as string,
    at: one.at as string,
    slug: one.slug as string,
    step: one.step as string,
    ...(typeof one.part === 'string' && one.part ? { part: one.part } : {}),
    title: one.title as string,
    line: one.line as string,
  }
}

/** Every open ask in this project, oldest first. Never throws and never writes. */
export function asksOf(project: string | null | undefined): AskView[] {
  try {
    const root = projectOf(project)
    const dir = root === null ? null : moduleDir(root, ID)
    if (root === null || dir === null) return []
    const path = join(dir, LOCAL_FOLDER, ASKS_FILE)
    if (!existsSync(path) || escapes(root, path)) return []
    const whole = JSON.parse(readFileSync(path, 'utf8')) as { asks?: unknown }
    return Array.isArray(whole.asks) ? whole.asks.flatMap((one) => askIn(one) ?? []) : []
  } catch {
    return []
  }
}

/** Keep the list as given; null when kept, else why not. */
function keepAsks(project: string | null | undefined, asks: readonly AskView[]): string | null {
  try {
    const root = projectOf(project)
    const made = makeDir(project)
    if (made.trouble || made.dir === null || root === null) return made.trouble ?? NOWHERE
    const local = localDir(root, made.dir)
    if ('why' in local) return local.why
    const path = join(local.dir, ASKS_FILE)
    const out = existsSync(path) ? escapes(root, path) : null
    if (out) return out
    const temporary = `${path}.${process.pid}.tmp`
    rmSync(temporary, { force: true })
    writeFileSync(temporary, `${JSON.stringify({ version: ASKS_VERSION, asks }, null, 2)}\n`, { flag: 'wx' })
    renameSync(temporary, path)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/** Keep one ask, in place of any earlier one on the same step. Null when kept, else why not. */
export function keepAsk(project: string, ask: AskView): string | null {
  return keepAsks(project, [...asksOf(project).filter((one) => !(one.slug === ask.slug && one.step === ask.step)), ask])
}

/**
 * The person's answer to an ask. `close`: the step is closed with the agent's line, and its conversation is
 * told (as every close is). `not-yet`: it stays open, and its conversation is told so. Either way the ask
 * is forgotten, and with it the Inbox item.
 */
export function answerAsk(project: string, id: string, answer: 'close' | 'not-yet'): Lived {
  const asks = asksOf(project)
  const ask = asks.find((one) => one.id === id)
  if (!ask) return { ok: false, error: 'That ask has been answered already, or taken back: nothing was changed.', status: 404 }
  const forget = () => keepAsks(project, asks.filter((one) => one.id !== id))
  const store = held(project)
  const journey = journeyIn(store, ask.slug)
  const at = journey ? planStepIds(journey.steps).indexOf(ask.step) : -1
  if (!journey || at < 0) {
    forget()
    return { ok: false, error: `“${ask.title}” is no longer in ${ask.slug}, so there is nothing to close. The ask is put away.`, status: 404 }
  }
  if (answer === 'close') {
    const out = closeStep(project, ask.slug, { position: at + 1 }, ask.line, 'person')
    if (out.ok) forget()
    return out
  }
  const why = forget()
  if (why) return { ok: false, error: `The ask could not be put away: ${why}` }
  const step = journey.steps[at]!
  return {
    ok: true,
    journey,
    keeper: Object.hasOwn(store.keepers, ask.slug) ? (store.keepers[ask.slug] ?? { by: 'journeys' }) : { by: 'journeys' },
    said: `“${ask.title}” stays open: not yet.`,
    tell: { places: placesOf(ask.slug, step), body: `The person answered “not yet” to closing the step “${ask.title}” of ${ask.slug}: it stays open. Ask them what is left, or carry on with it.` },
    change: null,
  }
}
