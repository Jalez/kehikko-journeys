import { LIMITS, SPACE_ID, doorSpaceOf, flatten, inSubtree, placeSpaceIds, rooted, spaceKeyOf, spaceOfKey, type SpaceHold, type SpaceLike, type SpaceNode } from 'kehikot-module-protocol'
import { askHost, projectOnTree } from 'kehikot-module-protocol/serve'

import { ID } from './manifest.ts'
import { ASK } from './project.ts'
import { projectOf } from './store.ts'

/**
 * Where a journey is: the space it is the journey of, at any depth.
 *
 * A journey is keyed by its space's KEY — the space's ids joined by `/`, root first (`spaceKeyOf`), `''` being
 * Root. In a project kept the flat way (`.kehikot/journeys/journeys.json`, before Kehikot moved it to the tree of
 * spaces) a journey is filed under its epic's slug, and an epic is a top-level space, so its slug IS its space's
 * key: the same journey has the same key in both layouts. On the tree, any space may hold one, Root included, and
 * a space's view reads its own and every space's under it (`store.ts`).
 *
 * The tree itself is the host's (`spaces.tree`). The doors are asked asynchronously and the store is not, so the
 * door asks the host once per request (`learnTree`, in `answer`) and the store reads what it said (`treeOf`). A
 * host that does not answer leaves the tree it said last; with none said at all, a project on the tree is not
 * read (`store.ts` says why) rather than read some other way.
 */

/** The project's tree of spaces as the host answered `spaces.tree`; `holds` say where each epic and part is held now. */
export interface TreeAt {
  tree: readonly SpaceNode[]
  holds: readonly SpaceHold[]
}

const known = new Map<string, TreeAt>()

/** The tree the host last said for this project, or null. */
export function treeOf(project: string): TreeAt | null {
  const root = projectOf(project)
  return root === null ? null : (known.get(root) ?? null)
}

/** Keep what the host said of a project's tree; null forgets it. Also what a test stands in for the host with. */
export function knowTree(project: string, at: TreeAt | null): void {
  const root = projectOf(project)
  if (root === null) return
  if (at) known.set(root, { tree: at.tree, holds: at.holds })
  else known.delete(root)
}

/** Ask the host for the project's tree, when the project is on it. Never throws: a host that does not answer leaves what it said last. */
export async function learnTree(project: string | null | undefined): Promise<TreeAt | null> {
  const root = projectOf(project)
  if (!root || !projectOnTree(root)) return null
  try {
    const asked = await askHost('spaces.tree', {}, { ...ASK.options, module: ID, project: root })
    if (asked.ok) knowTree(root, { tree: asked.data.tree, holds: asked.data.holds ?? [] })
  } catch {
    /* What was said last stands. */
  }
  return treeOf(root)
}

/** The longest a journey's key can be: every level of the deepest tree, each a slug and a slash. */
export const KEY_MOST = LIMITS.SPACE_DEPTH * (LIMITS.EPIC_SLUG + 1)

/**
 * Whether a value names a journey: `''` (Root) or space ids joined by `/`, each a space id, no deeper than a tree
 * may be. What every door asks before it looks a journey up, for the reasons `isSlug` gives in `store.ts`; a key
 * is never a path on disk (`moduleDir` builds that from the ids).
 */
export function isJourneyKey(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value === '') return true
  if (value.length > KEY_MOST) return false
  const ids = value.split('/')
  return ids.length <= LIMITS.SPACE_DEPTH && ids.every((id) => SPACE_ID.test(id))
}

/** The space ids a journey's key names, root first; `[]` for Root. */
export const idsOfKey = (key: string): string[] => [...spaceOfKey(key)]

/** A space's journey key. */
export const keyOf = (space: SpaceLike | null | undefined): string => spaceKeyOf(space)

/**
 * The tree a door call's `space` is found in (`doorSpaceOf`): what the host said for a project on the tree, else
 * what it says now of the project's spaces — in a flat project its epics and their parts. Null when no host answers.
 */
export async function doorTree(project: string): Promise<readonly SpaceNode[] | null> {
  const learned = await learnTree(project)
  if (learned) return learned.tree
  const root = projectOf(project)
  if (!root) return null
  try {
    const asked = await askHost('spaces.tree', {}, { ...ASK.options, module: ID, project: root })
    return asked.ok ? asked.data.tree : null
  } catch {
    return null
  }
}

/**
 * The journey a door call is about, as its key: the shared `space` argument (any depth, `[]` or `"/"` for Root),
 * else the older `slug` (a journey's key), else the calling conversation's own space, else Root: the protocol's
 * one rule (`doorSpaceOf`). Without a tree from the host, a path given is taken as it is written.
 */
export function journeyKeyOf(
  args: Record<string, unknown>,
  tree: readonly SpaceNode[] | null,
  place: Parameters<typeof doorSpaceOf>[2],
): { ok: true; key: string } | { ok: false; why: string } {
  const slug = typeof args.slug === 'string' ? args.slug.trim() : ''
  const space = args.space !== undefined && args.space !== null ? args.space : slug ? idsOfKey(slug) : undefined
  if (!tree) {
    const written = Array.isArray(space) ? space.join('/') : typeof space === 'string' ? (space.trim() === '/' ? '' : space.trim()) : null
    if (written !== null) return isJourneyKey(written) ? { ok: true, key: written } : { ok: false, why: 'space is a path of ids ("auth/sign-in"), or [] for Root.' }
    /* Nothing named and no tree to find a place's space in: the same rule over an empty tree, the conversation's
       own place as it says it, else Root. */
    const own = doorSpaceOf({}, [], place)
    if (own.ok) return { ok: true, key: keyOf(own.ids) }
    /* Its place as it says it: its space, else its epic and parts — an older host names a place by those alone. */
    return { ok: true, key: keyOf(placeSpaceIds({ epic: place?.epic, parts: place?.parts, space: place?.space?.map((one) => one.id) })) }
  }
  const at = doorSpaceOf(space === undefined ? {} : { space }, tree, place)
  return at.ok ? { ok: true, key: keyOf(at.ids) } : { ok: false, why: at.why }
}

/**
 * Of the journeys' keys, those in `view`'s subtree (`inSubtree`: the space itself and everything under it; Root's
 * is all), in the tree's order — THE walk, `flatten(rooted(tree))` — each with its depth under `view`. Without a
 * tree from the host (a flat project), in the order given, which in that layout are the epics.
 */
export function subtreeKeys(project: string, keys: readonly string[], view: string): { key: string; depth: number }[] {
  const at = treeOf(project)
  const viewIds = idsOfKey(view)
  const inView = keys.filter((key) => inSubtree(viewIds, idsOfKey(key)))
  if (!at) return inView.map((key) => ({ key, depth: idsOfKey(key).length - viewIds.length }))
  const order = flatten(rooted(at.tree)).map(({ node }) => keyOf(node.ids))
  return order.filter((key) => inView.includes(key)).map((key) => ({ key, depth: idsOfKey(key).length - viewIds.length }))
}
