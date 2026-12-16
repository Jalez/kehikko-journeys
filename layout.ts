import { existsSync, readFileSync } from 'node:fs'

import { PLAN_FILE, moduleFile, nodeOf, spaceOfHeld, spaceOwnIn, type SpaceOwn, type SubtreeNode } from 'kehikot-module-protocol'
import { copyIntoTree, movedIntoTree, projectOnTree } from 'kehikot-module-protocol/serve'

import { ID } from './manifest.ts'
import { escapes, projectOf } from './root.ts'
import { idsOfKey, isJourneyKey, keyOf, treeOf, type TreeAt } from './spaces.ts'
import { splitByTree, type Piece } from './split.ts'

/*
 * Where this module's journeys are in a project: the file's name, how the project keeps them (flat or on the tree of
 * spaces), the place of one journey, and what a space holds of its own. Read by the store and by `plans.ts`; it reads
 * neither, so neither is in an import cycle with the other (check:health).
 */

/** This app's own file, inside its own folder. A constant, never an argument. */
export const FILE = 'journeys'

/**
 * Where a record is kept as it was, the first time it is rewritten as one
 * step to a part: a file beside the journeys, holding each such record by
 * slug and what was decided about it. Written once per journey and never
 * over an entry already there, so it is always the record a PERSON last had.
 */
export const BEFORE = 'journeys.before-parts'

/**
 * The sentence for "there is no project open", written once.
 *
 * One string, because it is said by every write door and drawn on the page, and
 * a refusal worded three ways reads as three different problems.
 */
export const NOWHERE =
  'no project is open, so there is nowhere to keep this. A journey lives in the project it is about, at '
  + '.kehikot/journeys/journeys.json inside it, and this app will not guess which project was meant — a guess writes '
  + 'somebody’s journey into a folder they will never look in, and says it saved. Open a project on this canvas, or '
  + 'name one.'

/**
 * How this project keeps its journeys: the flat file (`tree: null`), or one file per space on the tree of spaces
 * (`tree`: what the host said of it), or a sentence for why it cannot be read now.
 *
 * On the tree, the flat file moves in once, the first time it is read there (`moveIntoTree`): each epic's journey
 * into the space that holds the epic now, split into the journeys of the spaces under it, the project's own files
 * into Root's folder, the flat folder kept. Until
 * the host has said what the tree is, a project on it is neither read nor written: a journey cannot be found in a
 * space nobody named, and walking the folders instead would be a second walk of the tree.
 */
export type Layout = { tree: TreeAt | null } | { trouble: string }

export const NO_TREE =
  'this project keeps its journeys in its tree of spaces, and no Kehikot host has said what that tree is, so nothing '
  + 'was read or written. Open the project in Kehikot.'

export function layoutOf(root: string): Layout {
  if (!projectOnTree(root)) return { tree: null }
  const at = treeOf(root)
  if (!at) return { trouble: NO_TREE }
  const moved = moveIntoTree(root, at)
  return moved ? { trouble: moved } : { tree: at }
}

/** What this module keeps beside its journeys that is the whole project's, moved into Root's folder as it is. */
const projectFiles = (): string[] => ['kinds.json', 'local', `${BEFORE}.json`]

/**
 * The flat folder moved into the tree, once, through the protocol's one move (staged, read back, switched by
 * `moved.json` last; the flat folder is kept for the person to remove). Each epic's journey goes into the space that
 * holds that epic now (`spaceOfHeld`), filed there under that space's own id, split along the spaces under it
 * (`splitByTree` in `split.ts`): each sub-space's steps, and the steps under them, into that sub-space's own journey
 * at any depth, and one step per sub-space in each journey above; the project's
 * own files (`projectFiles`) go to Root. A journey whose epic is in no space any more is not moved: it stays in the
 * flat file, untouched, and nothing on the tree shows it. What the journeys publish (their plans and holdings) is
 * not moved: it is published again, per space, from the journeys (`backfill`). Null when moved (or there was
 * nothing to move, or it moved before), else why not.
 */
export function moveIntoTree(root: string, at: TreeAt): string | null {
  if (movedIntoTree(root, ID)) return null
  const flat = moduleFile(root, ID, FILE)
  let journeys: Record<string, unknown> = {}
  let version: unknown = 1
  if (flat !== null && existsSync(flat)) {
    try {
      const raw = JSON.parse(readFileSync(flat, 'utf8')) as Record<string, unknown>
      version = raw.version ?? 1
      if (raw.journeys && typeof raw.journeys === 'object' && !Array.isArray(raw.journeys)) journeys = raw.journeys as Record<string, unknown>
    } catch (e) {
      return `${flat} could not be read (${e instanceof Error ? (e.message.split('\n')[0] ?? '') : String(e)}), so the journeys were not moved into the tree of spaces and nothing was read. Fix or move it.`
    }
  }
  const from = `${FILE}.json`
  /* Each epic's own journey is placed first, then what was split off into the spaces under it (`splitByTree`), so a
     space that holds an epic of its own keeps that epic's journey; a space two splits reach takes the first. */
  const epics: Piece[] = []
  const split: Piece[] = []
  for (const [slug, record] of Object.entries(journeys)) {
    if (!isSlug(slug) || !record || typeof record !== 'object' || Array.isArray(record)) continue
    const held = spaceOfHeld(at.holds, slug)
    const node = (held ? nodeOf(at.tree, held) : null) ?? nodeOf(at.tree, [slug])
    if (!node) continue
    const [own, ...under] = splitByTree(record as Record<string, unknown>, node)
    epics.push(own!)
    split.push(...under)
  }
  const pieces: { from: string; text?: string; to: { space: string[]; path: string } }[] = []
  const placed = new Set<string>()
  for (const { node, record } of [...epics, ...split]) {
    if (placed.has(keyOf(node.ids))) continue
    placed.add(keyOf(node.ids))
    pieces.push({ from, text: `${JSON.stringify({ version, journeys: { [node.id]: { ...record, slug: node.id } } }, null, 2)}\n`, to: { space: [...node.ids], path: from } })
  }
  for (const name of projectFiles()) pieces.push({ from: name, to: { space: [], path: name } })
  const done = copyIntoTree(root, ID, pieces)
  return done.outcome === 'refused' ? done.why : null
}

/* ------------------------------------------------------------------ *
 * A slug is a name, not a path — and now it cannot become one
 * ------------------------------------------------------------------ */

const SLUG = /^[a-z0-9-]{1,80}$/

/**
 * The one check every read and write in this file runs first.
 *
 * ## The reason changed; the check did not
 *
 * It used to be a fence around the filesystem. A slug became a FILENAME —
 * `data/<slug>.json` — so `../../etc/passwd` was a traversal waiting for
 * somebody to forget the check at one new call site, and the class of
 * characters was chosen for having no way out of a directory.
 *
 * A slug is now a KEY in one document. There is no join, no filename, and
 * nothing a slug can be that would leave the folder — the traversal is not
 * refused, it is unsayable. That is a strictly stronger position than the one
 * the old check defended, and it is the main reason one file beat fourteen.
 *
 * The check stays, for the three reasons that survive:
 *
 *  - A key is a string a caller chose, and a store keyed by strings a caller
 *    chose is one missing `Object.hasOwn` away from answering with
 *    `constructor`. The protocol package's essay on `MODULE_ID` is about this
 *    exact hazard; this pattern refuses those names, and `journeyIn` asks the
 *    object rather than its prototype anyway.
 *  - It bounds what goes on screen and into a JSON key before either has to
 *    carry it.
 *  - The host's `epic` obeys the same pattern, and a slug this app accepted
 *    that a host would refuse is a journey nothing can ever point at.
 *
 * The callers are still a browser, an agent over MCP, and whatever else on this
 * machine found the port — loopback is a fence around the machine, not around
 * the programs on it.
 */
export function isSlug(value: unknown): value is string {
  return typeof value === 'string' && SLUG.test(value)
}

/** What a space holds of its own in this module's `steps.json` in its folder, or null when it holds nothing there. */
export function ownOf(root: string, ids: readonly string[]): SpaceOwn | null {
  try {
    const file = moduleFile(root, ID, PLAN_FILE, ids)
    if (file === null || !existsSync(file) || escapes(root, file)) return null
    return spaceOwnIn((JSON.parse(readFileSync(file, 'utf8')) as { own?: unknown }).own)
  } catch {
    return null
  }
}

/** Where one journey is written: the project, the entry in its file, and its space on the tree (null: the flat file). */
export type Where = { root: string; entry: string; node: SubtreeNode | null } | { error: string }

/**
 * Why a space below an epic, or Root, has no journey in a project kept the flat way: what will happen, when, and how
 * to make it happen now. The host moves a project to the tree of spaces by itself (at its start, and when the project
 * is added) unless git tracks its `.kehikot`, which waits for the person's press in the Inbox; its door's
 * `move_to_tree` does the move, or asks the person, and says why it has not happened. Then `moveIntoTree` splits.
 */
export function notMovedYet(key: string): string {
  const epic = key.includes('/') ? `; its epic's journey is "${idsOfKey(key)[0]}"` : ''
  return `this project still keeps one journey per epic, so there is no journey for "${key || 'Root'}" yet${epic}. `
    + 'Kehikot moves a project to the tree of spaces by itself when it starts or the project is added, unless git tracks '
    + 'its .kehikot: then the person presses “Move it” on the project’s Inbox line about the tree of spaces. The kehikko '
    + 'door’s move_to_tree does the move (or asks the person) and says why it has not happened. Once the project is on '
    + 'the tree, Journeys splits each epic’s journey into the journeys of the spaces under it, at every depth, the next '
    + 'time it reads the project.'
}

/**
 * Where the journey with this key is kept, or why it cannot be. On the tree: the space the key names, which must be
 * in the tree the host said, at any depth, Root included. Flat: an epic's slug, the only journeys that layout has.
 */
export function placeOf(projectPath: string | null | undefined, key: string): Where {
  const root = projectOf(projectPath)
  if (root === null) return { error: NOWHERE }
  if (!isJourneyKey(key)) return { error: 'that is not a journey name' }
  const at = layoutOf(root)
  if ('trouble' in at) return { error: at.trouble }
  if (!at.tree) return isSlug(key) ? { root, entry: key, node: null } : { error: notMovedYet(key) }
  const node = nodeOf(at.tree.tree, idsOfKey(key))
  return node
    ? { root, entry: node.id, node }
    : { error: `"${key}" is not a space in this project's tree of spaces any more. Read the tree again and name the space where it is now.` }
}
