import { LIMITS, type ActivityItem } from 'kehikot-module-protocol'

/**
 * A step's conversation saying it is done (`im_done`, 1.24.0), as the page is handed it: one ask per step,
 * waiting for the person's Close or Not yet. Pure, and shared by the page and the server (`asks.ts` beside
 * `doors.ts` keeps them).
 *
 * The person is told in their Inbox: the page reports every open ask as one `attention` item
 * (`activity.set`), placed at the step's epic and part, and draws Close and Not yet on the step itself. An
 * answered ask leaves the list at once, and with it the Inbox item.
 */
export interface AskView {
  id: string
  at: string
  /** The journey (epic) and the step's id in its plan. */
  slug: string
  step: string
  /** The step's part, where it has one: where its Inbox item is placed. */
  part?: string
  title: string
  /** What the agent said it was done by, in a line: the line the step is closed with. */
  line: string
}

/** The Inbox item id of an ask, unique within this module. */
export const askItemId = (ask: Pick<AskView, 'id'>): string => `done-ask:${ask.id}`

const clip = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text)

/** The Inbox items for the open asks, one each, the oldest first. */
export function askItems(asks: readonly AskView[]): ActivityItem[] {
  return [...asks]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, LIMITS.ACTIVITY_ITEMS)
    .map((ask) => {
      const since = Date.parse(ask.at)
      return {
        id: askItemId(ask),
        state: 'attention' as const,
        label: clip(`Done? “${ask.title}”: close it, or not yet`, LIMITS.ACTIVITY_LABEL),
        detail: clip(`Its conversation says: ${ask.line}`, LIMITS.ACTIVITY_DETAIL),
        place: { epic: ask.slug, ...(ask.part ? { parts: [ask.part] } : {}) },
        ...(Number.isFinite(since) ? { since } : {}),
      }
    })
}

/** The open ask on one step, or null. */
export function askOn(asks: readonly AskView[] | undefined, slug: string, step: string): AskView | null {
  return asks?.find((one) => one.slug === slug && one.step === step) ?? null
}
