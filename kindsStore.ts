import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { moduleDir } from 'kehikot-module-protocol'

import { changesOf, forgetChange, keepChange, newId, stable, type By, type KindsChanged } from './life.ts'
import { ID } from './manifest.ts'
import { NOWHERE, escapes, makeDir, projectOf } from './store.ts'
import type { ChangeView } from './src/life.ts'
import { KINDS_DATA_VERSION, SHIPPED_KINDS, editKinds, kindsIn, type KindEdit, type WorkKind } from './src/workKinds.ts'

/**
 * The project's kinds of work, kept (`src/workKinds.ts` has what a kind is and the edits).
 *
 * `<project>/.kehikot/journeys/kinds.json`: `{ dataVersion, kinds }`. Shared with the project like the journeys,
 * since the kinds are how this project's work is done. There is no file until the first edit: until then the four
 * shipped kinds are the table, read from here, and nothing is written into anybody's project because a page was
 * opened. A file that will not read is left as it is, said, and not written over.
 *
 * Every edit, the person's or an agent's, is kept as a change with a Take back (`life.ts`, `KindsChanged`): the
 * table as it was, and as the edit left it. Taking it back puts the table back while nobody has edited it since.
 */

export const KINDS_FILE = 'kinds.json'

export interface KindsRead {
  kinds: WorkKind[]
  /** Whether the table is the project's own file; false while it is the shipped four. */
  kept: boolean
  /** Why the file could not be read, when it could not: the table is then the shipped four, and nothing is written. */
  trouble: string | null
}

function pathIn(project: string | null): { path: string; root: string } | null {
  const root = projectOf(project)
  const dir = root === null ? null : moduleDir(root, ID)
  return root === null || dir === null ? null : { path: join(dir, KINDS_FILE), root }
}

/** The project's table. Never throws and never writes. */
export function readKinds(project: string | null): KindsRead {
  const shipped = { kinds: SHIPPED_KINDS.map((one) => ({ ...one, doneWhen: [...one.doneWhen] })), kept: false }
  const at = pathIn(project)
  if (!at || !existsSync(at.path)) return { ...shipped, trouble: null }
  const out = escapes(at.root, at.path)
  if (out) return { ...shipped, trouble: out }
  try {
    const kinds = kindsIn(JSON.parse(readFileSync(at.path, 'utf8')))
    if (kinds === null) return { ...shipped, trouble: `${at.path} is not a table of kinds, so it is left as it is.` }
    return { kinds, kept: true, trouble: null }
  } catch (error) {
    return { ...shipped, trouble: `${at.path} could not be read (${error instanceof Error ? error.message : String(error)}), so it is left as it is.` }
  }
}

/** Write the table whole (null: no file, the shipped four again). Null when written, else why not. */
function writeKinds(project: string | null, kinds: readonly WorkKind[] | null): string | null {
  try {
    const made = makeDir(project)
    const root = projectOf(project)
    if (made.trouble || made.dir === null || root === null) return made.trouble ?? NOWHERE
    const path = join(made.dir, KINDS_FILE)
    const out = existsSync(path) ? escapes(root, path) : null
    if (out) return out
    if (kinds === null) {
      rmSync(path, { force: true })
      return null
    }
    const temporary = `${path}.${process.pid}.tmp`
    rmSync(temporary, { force: true })
    writeFileSync(temporary, `${JSON.stringify({ dataVersion: KINDS_DATA_VERSION, kinds }, null, 2)}\n`, { flag: 'wx' })
    renameSync(temporary, path)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export type KindsDone = { ok: true; kinds: WorkKind[]; said: string; change: ChangeView | null } | { ok: false; error: string; status?: number }

/** One edit of the project's table, kept with its Take back. An edit that changes nothing writes nothing. */
export function changeKinds(project: string | null, edit: KindEdit, by: By, now: Date = new Date()): KindsDone {
  if (projectOf(project) === null) return { ok: false, error: NOWHERE, status: 409 }
  const had = readKinds(project)
  if (had.trouble) return { ok: false, error: `${had.trouble} Nothing was changed.`, status: 409 }
  const out = editKinds(had.kinds, edit)
  if (!out.ok) return out
  if (!out.changed) return { ok: true, kinds: had.kinds, said: out.said, change: null }
  const why = writeKinds(project, out.kinds)
  if (why) return { ok: false, error: `${why} Nothing was changed.` }
  const change: KindsChanged = { id: newId(), at: now.toISOString(), by, kind: 'kinds', title: out.said, said: out.said, before: had.kept ? had.kinds : null, after: stable(out.kinds), ...(by === 'person' ? { seen: true } : {}) }
  const kept = keepChange(project, change)
  return { ok: true, kinds: out.kinds, said: `${out.said}${kept.unkept}`, change: kept.view }
}

/** The edits of the kinds that can be taken back, oldest first, as the page is handed them. */
export function kindsChanges(project: string | null): ChangeView[] {
  return changesOf(project).flatMap((one) => (one.kind === 'kinds' ? [{ id: one.id, kind: one.kind, by: one.by, at: one.at, said: `${one.by === 'person' ? 'You' : 'An agent'}: ${one.said}`, seen: one.seen === true }] : []))
}

/** Whether a kept change is an edit of the kinds: its Take back is `takeBackKinds`. */
export function isKindsChange(project: string | null, id: string): boolean {
  return changesOf(project).some((one) => one.id === id && one.kind === 'kinds')
}

/** Take back one edit of the kinds, while the table is still as it left it. */
export function takeBackKinds(project: string | null, id: string): KindsDone {
  const change = changesOf(project).find((one): one is KindsChanged => one.id === id && one.kind === 'kinds')
  if (!change) return { ok: false, error: 'That change is no longer kept, so there is nothing to take back.', status: 404 }
  const now = readKinds(project)
  if (now.trouble) return { ok: false, error: `${now.trouble} Nothing was taken back.`, status: 409 }
  if (stable(now.kinds) !== change.after) return { ok: false, error: 'The kinds have been edited since, so that edit was not taken back.', status: 409 }
  const before = change.before === null ? null : kindsIn({ kinds: change.before })
  const why = writeKinds(project, before)
  if (why) return { ok: false, error: `${why} Nothing was taken back.` }
  forgetChange(project, id)
  return { ok: true, kinds: before ?? readKinds(project).kinds, said: `Took back: ${change.said}`, change: null }
}
