import { decisionAgent, LIMITS, SPACE_ID } from 'kehikot-module-protocol'
import { isAbsolute } from 'node:path'
import { publishedPlan } from './plans.ts'
import { isJourneyKey, learnTree } from './spaces.ts'
import { held, journeyIn, writeJourney } from './store.ts'

export const DECISION_PATH = '/api/decision/answer'

/** Only called after vouchHost. Read and write together after the last host lookup. */
export async function answerDecision(
  body: Record<string, unknown>,
  resolve: (path: string) => Promise<{ ok: true; path: string } | { ok: false; error: string }>,
): Promise<Response> {
  const refuse = (error: string, status = 409) => Response.json({ ok: false, error }, { status })
  const { project, space, step, gate, question, answer } = body
  if (typeof project !== 'string' || !isAbsolute(project) || !Array.isArray(space)
    || !space.every(id => typeof id === 'string' && SPACE_ID.test(id)) || !isJourneyKey(space.join('/'))
    || typeof step !== 'string' || !step || typeof gate !== 'string' || !gate
    || typeof question !== 'string' || !question.trim() || typeof answer !== 'string' || !answer.trim() || answer.length > LIMITS.MESSAGE_BODY) {
    return refuse('Expected a project folder, space path, step, gate, question and answer.', 400)
  }
  const at = await resolve(project)
  if (!at.ok) return refuse(at.error)
  await learnTree(at.path)
  const store = held(at.path)
  const journey = journeyIn(store, space.join('/'))
  if (!journey || store.trouble) return refuse(store.trouble || 'This journey is no longer available.')
  const planned = publishedPlan(journey)?.steps.find(one => one.id === step)
  const target = planned?.gates.find(one => one.id === gate)
  const raw = journey.gates?.find(one => one.id === gate)
  if (!raw || !target || target.kind !== 'decision' || target.ref || decisionAgent(target.owner, [])
    || target.title !== question || raw.title.trim() !== question) {
    return refuse('This step no longer asks that question.')
  }
  const saved = () => Response.json({ ok: true })
  if (target.done) {
    return raw.answer === answer && raw.answeredStep === step ? saved() : refuse('This decision is already settled.')
  }
  if (planned?.marked || planned?.aside) return refuse('This step is no longer waiting.')
  const gates = journey.gates!.map(one => one === raw
    ? { ...one, state: 'done', doneBy: 'the person', doneAt: new Date().toISOString(), answer, answeredStep: step }
    : one)
  const written = writeJourney(at.path, { ...journey, gates })
  return written.ok ? saved() : refuse(written.error)
}
