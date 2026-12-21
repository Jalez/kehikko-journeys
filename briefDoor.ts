import { vouchHost, type Before } from 'kehikot-module-protocol/serve'

import { answerDecision, DECISION_PATH } from './decision.ts'
import { stepOfPart } from './parts.ts'
import { resolveProject } from './project.ts'
import { readKinds } from './kindsStore.ts'
import { briefOf } from './src/brief.ts'
import { held, isSlug, journeyIn, planOf } from './store.ts'

/**
 * `steps.brief` (Kehikot's map design §3): what an agent asked to do one step of a journey is told — the title and
 * the brief `briefOf` builds from the plan and nothing else, the very ones a person's Start and `start_step` send.
 * A host whose space starts its own steps asks this before it starts one, so what runs is the plan's own words.
 *
 *     POST /api/brief { project, epic, step }  →  { title, brief }
 *
 * Only Kehikot itself is answered (`vouchHost`: its caller header, and a server pass this module asks the hosts that
 * started it about). No page, agent or other module can have a brief from here, so none can steer a start through it.
 * The project is the host's to vouch for too (`resolveProject`): a folder is only read once the host says it is one.
 * The brief is read-only. The same host and project checks protect POST /api/decision/answer
 * (decision.ts), which writes the person's answer and settles the waiting gate.
 */

export const BRIEF_PATH = '/api/brief'
const BODY_MOST = 16 * 1024

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export interface BriefDoorOptions {
  /** Default `vouchHost`. Tests pass their own. */
  vouch?: (headers: Headers) => Promise<{ ok: true } | { ok: false; why: string }>
  /** Default `resolveProject`. Tests pass their own. */
  project?: (path: string) => Promise<{ ok: true; path: string } | { ok: false; error: string }>
}

export function briefDoor(options: BriefDoorOptions = {}): Before {
  return async (request, { url }) => {
    const decision = url.pathname === DECISION_PATH
    if (!decision && url.pathname !== BRIEF_PATH) return undefined
    if (request.method !== 'POST') return json({ ok: false, error: 'this door takes POST' }, 405)
    const vouched = await (options.vouch ?? ((headers: Headers) => vouchHost(headers)))(request.headers)
    if (!vouched.ok) return json({ ok: false, error: vouched.why }, 403)
    let body: Record<string, unknown>
    try {
      const text = await request.text()
      if (text.length > (decision ? 64 * 1024 : BODY_MOST)) return json({ ok: false, error: 'that body is too large' }, 413)
      const read = JSON.parse(text) as unknown
      if (!read || typeof read !== 'object' || Array.isArray(read)) throw new Error('not an object')
      body = read as Record<string, unknown>
    } catch {
      return json({ ok: false, error: 'the body must be a JSON object' }, 400)
    }
    if (decision) return answerDecision(body, options.project ?? resolveProject)
    const { project, epic, step } = body
    if (typeof project !== 'string' || !project.trim() || typeof epic !== 'string' || !isSlug(epic) || typeof step !== 'string' || !step || step.length > 200) {
      return json({ ok: false, error: 'a brief is asked for { project, epic, step }: the project’s folder, the epic’s slug, the step’s id' }, 400)
    }
    const at = await (options.project ?? resolveProject)(project.trim())
    if (!at.ok) return json({ ok: false, error: at.error }, 409)
    const store = held(at.path)
    if (store.nowhere || store.trouble) return json({ ok: false, error: store.trouble ?? 'no journeys are kept in that project' }, 404)
    const journey = journeyIn(store, epic)
    if (!journey) return json({ ok: false, error: `no journey "${epic}" in that project` }, 404)
    if (planOf(journey).kind === 'elsewhere') return json({ ok: false, error: `${epic}'s steps are kept somewhere this app cannot read` }, 404)
    const index = stepOfPart(journey, step)
    const built = index >= 0 ? briefOf(journey, index, readKinds(at.path).kinds) : null
    if (!built) return json({ ok: false, error: `"${step.slice(0, 60)}" names no step of ${epic}` }, 404)
    return json({ title: built.title, brief: built.brief })
  }
}
