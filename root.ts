import { realpathSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'

import { within } from 'kehikot-module-protocol'

/*
 * The project a request names, resolved and fenced: the one place a project path becomes a folder. Its own file so that
 * what reads a project's layout (`layout.ts`, `spaces.ts`) does not import the store that writes it.
 */

/** The project, resolved — or null for "no project", or a sentence for a refusal. */
export function projectRoot(projectPath: string | null | undefined): { path: string } | { trouble: string } | null {
  if (typeof projectPath !== 'string') return null
  const raw = projectPath.trim()
  if (!raw) return null
  if (raw.length > 4096) return { trouble: 'that project path is longer than any path on this machine can be.' }
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) {
      return { trouble: 'that project path has a control character in it, and no real path does.' }
    }
  }
  if (!isAbsolute(raw)) {
    return {
      trouble:
        `"${raw}" is not an absolute path. A project is somewhere on this machine, and a relative path would be `
        + 'resolved against whatever directory this app happens to have been started in.',
    }
  }
  let resolved: string
  try {
    resolved = realpathSync(raw)
    if (!statSync(resolved).isDirectory()) {
      return { trouble: `"${raw}" is not a folder, so there is nowhere under it to keep anything.` }
    }
  } catch {
    return { trouble: `there is no folder at "${raw}" on this machine, so nothing can be read or written under it.` }
  }
  return { path: resolved }
}

/**
 * The project as this app names it to itself: absolute, real, no trailing
 * slash — or `null` when there is no project, or when the path is refused.
 *
 * Exported because the write ticket is derived from it; see `doors.ts`. Two
 * spellings of one project — `/p`, `/p/`, a symlink that lands on `/p` — have
 * to produce one ticket, or a page that named its project slightly differently
 * from the last time would find its writes refused for a reason nobody could
 * see from either side.
 */
export function projectOf(projectPath: string | null | undefined): string | null {
  const root = projectRoot(projectPath)
  return root !== null && 'path' in root ? root.path : null
}

/** The fence: a sentence if `child` is not really under `root`, null if it is. */
export function escapes(root: string, child: string): string | null {
  let real: string
  try {
    real = realpathSync(child)
  } catch {
    return `${child} could not be resolved, so this app will not write through it.`
  }
  if (within(root, real)) return null
  return (
    `${child} resolves to ${real}, which is outside the project it claims to be inside. Nothing has been read or `
    + 'written: a folder that points somewhere else is how one project’s data ends up in another’s, and it is refused '
    + 'rather than followed.'
  )
}
