import { AGENT_TASKS, LIMITS, callDeclined, callUnavailable, closedSaid, messageSendResult, serviceCalled, type MessagePlace, type ServicesCallResult } from 'kehikot-module-protocol'
import { askHost } from 'kehikot-module-protocol/serve'
import { ID } from './manifest.ts'

/** What a step's conversation is to be told, and where it may be. */
export interface Tell {
  places: MessagePlace[]
  body: string
}

/* ------------------------------------------------------------------ telling */

export interface Teller {
  /** Tell every conversation at a place, from this server, through the host. */
  tell: (project: string, place: MessagePlace, body: string) => Promise<{ ok: boolean; why: string }>
}

/** How this server tells; a test stands another in. The host's `messages.tell`, with the project named. */
export const TELL: Teller = {
  async tell(project, place, body) {
    const asked = await askHost('messages.tell', { to: { place }, body: body.slice(0, LIMITS.MESSAGE_BODY), kind: 'note' }, { module: ID, project })
    if (!asked.ok) return { ok: false, why: asked.why }
    const read = messageSendResult.safeParse(asked.data)
    if (!read.success) return { ok: false, why: 'Kehikot answered with something that is not an answer to it.' }
    return read.data.outcome === 'sent' ? { ok: true, why: '' } : { ok: false, why: read.data.why || 'Kehikot declined, and did not say why.' }
  },
}

/** Tell the step's conversation, and say what came of it in a sentence (empty when there was nothing to tell). Never throws. */
export async function told(project: string, tell: Tell | null, teller: Teller = TELL): Promise<string> {
  if (!tell) return ''
  if (!tell.places.length) return ' It is in no part, so no conversation of its own was told.'
  const why: string[] = []
  let sent = 0
  for (const place of tell.places) {
    const out = await teller.tell(project, place, tell.body).catch((error: unknown) => ({ ok: false, why: error instanceof Error ? error.message : String(error) }))
    if (out.ok) sent += 1
    else if (!why.includes(out.why)) why.push(out.why)
  }
  if (sent) return ' Its conversation was told.'
  return ` Its conversation could not be told: ${why.join(' ')}`
}

/* ------------------------------------------------------------------ stopping a dropped step's conversation */

/** What a stop came to; `tooOld`: the host does not answer `services.call` at all. */
export type Stop = ServicesCallResult & { tooOld?: boolean }

export interface Stopper {
  /** Ask the host to stop the conversation this module started for a step (`agent.tasks.stop`, 2.125.0), for the conversation the token names. */
  stop: (project: string, token: string, forStep: { epic: string; id: string }) => Promise<Stop>
}

/** How this server asks; a test stands another in. */
export const STOP: Stopper = {
  async stop(project, token, forStep) {
    const asked = await askHost('services.call', { service: AGENT_TASKS, op: 'stop', body: { forStep }, token }, { module: ID, project, timeoutMs: LIMITS.SERVICE_CALL_MS })
    if (asked.ok) return serviceCalled(AGENT_TASKS, 'stop', asked.data)
    if (asked.declined === 'host-too-old') return { ...callDeclined(asked.why), tooOld: true }
    return asked.refused === 'grant' ? callDeclined(asked.why) : callUnavailable(asked.why)
  },
}

/** Whether a stop came to nothing because the host is from before 2.125.0: it relays no stop, or no call at all. */
export const stopTooOld = (said: Stop): boolean => said.tooOld === true || (said.outcome === 'declined' && said.why === closedSaid(AGENT_TASKS, 'stop'))

/**
 * Stop a dropped step's conversation, and say what came of it in a sentence. Empty when there is nothing to
 * add to what telling it already said: no token to ask with, or a host from before 2.125.0, which is told the
 * dropped step in words only (`told`). Never throws.
 */
export async function stopped(project: string, token: string | null, forStep: { epic: string; id: string } | undefined, stopper: Stopper = STOP): Promise<string> {
  if (!token || !forStep) return ''
  const said: Stop = await stopper.stop(project, token, forStep).catch((error: unknown) => callUnavailable(error instanceof Error ? error.message : String(error)))
  if (said.outcome === 'answered') {
    const { outcome, why } = (said.answer ?? {}) as { outcome?: string; why?: string }
    if (outcome === 'stopped') return ` ${why || 'Its conversation was stopped.'}`
    return ` Its conversation was not stopped: ${why || 'Kehikot did not say why.'}`
  }
  if (stopTooOld(said)) return ''
  if (said.outcome === 'asked') return ' Kehikot asks the person whether to stop its conversation.'
  if (said.outcome === 'declined') return ` Its conversation was not stopped: ${said.why}`
  return ` Its conversation could not be stopped: ${said.why}`
}
