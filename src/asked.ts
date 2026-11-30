/**
 * That a step was asked to be started, as this module knows it: when, by whom, and what it was told at
 * the time. Never whether anything is running: a person's choice in the host's dialog is not sent here,
 * and what becomes of a conversation is its agent's to say. So the words are "Asked to start", a time,
 * and how the ask was answered.
 */
export const ASKED_CAME = ['dialog', 'accepted', 'unknown'] as const
export type AskedCame = (typeof ASKED_CAME)[number]

export interface AskedToStart {
  /** When, as an ISO time: this server's clock. */
  at: string
  /** `person`: a press on this module's page. `agent`: `start_step`. */
  by: 'person' | 'agent'
  /**
   * `dialog`: the host asked the person, and their answer is theirs. `accepted`: an agent took it (and may
   * still fail to start it). `unknown`: nothing usable came back, so it may have been done.
   */
  came: AskedCame
}

/** One entry of the file, or null when it is not one. */
export function askedIn(value: unknown): AskedToStart | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { at, by, came } = value as Record<string, unknown>
  if (typeof at !== 'string' || at.length > 40 || !Number.isFinite(Date.parse(at))) return null
  if ((by !== 'person' && by !== 'agent') || !(ASKED_CAME as readonly unknown[]).includes(came)) return null
  return { at, by, came: came as AskedCame }
}

/** The time as a person reads it: today's is the clock's, another day's has its date. */
export function timeSaid(at: string, now: Date = new Date()): string {
  const when = new Date(at)
  const clock = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return when.toDateString() === now.toDateString() ? clock : `${when.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })}, ${clock}`
}

/** What the step says: what was done, never a state. */
export function askedSaid(asked: AskedToStart, now: Date = new Date()): string {
  return `${asked.by === 'agent' ? 'An agent asked to start it' : 'Asked to start'}, ${timeSaid(asked.at, now)}`
}

/** The rest of it, for the tooltip. */
export const ASKED_ABOUT: Record<AskedCame, string> = {
  dialog: 'Kehikot asked whether to start it. What was chosen there is not told to Journeys, so this says nothing of whether anything runs.',
  accepted: 'An agent took it. Whether it started, and whether it still runs, is said by that agent and not here.',
  unknown: 'Nothing usable was answered, so it is not known whether anything was started.',
}
