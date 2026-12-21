import {
  readTrackerRef,
  type TrackerReading,
  type TrackerRow,
} from 'kehikot-module-protocol'

import type { JourneyView, Live } from '../kinds.ts'
import { gatesOf } from '../gates.ts'
import { REF_IN_PROSE } from '../refs.ts'

/**
 * Everything this page knows about a reference, and it is all read rather than
 * inferred.
 *
 * ## Why these are functions of `live` and not of a module-level variable
 *
 * They used to close over the page's own `live`, which meant the only way to
 * ask "what does this app conclude about a merged change with a review on it?"
 * was to open a browser and look at a dot. The rail is the one thing on this
 * page that makes a CLAIM — every other pixel restates something a person wrote
 * or a tracker said — so it is the one thing that most needs to be checkable
 * without a browser. Passing the reading in costs one argument at each call
 * site and buys a suite that can enumerate every branch.
 *
 * ## One reading, by the spelling it was asked for
 *
 * `live` is what `tracker.get` answered: the host's shared reading, a row per
 * ref, each row saying itself whether it is an issue or a change. There used
 * to be four bags here — GitLab issues by number, merge requests by number,
 * GitHub issues and pull requests by ref — and whether `gh#41` was an issue
 * depended on which bag the host had filed it in. A row says `kind`, and that
 * is the end of it.
 *
 * Nothing here guesses. A ref with no row has not been seen — never open, and
 * never closed — and `missing` says why.
 */

/** Whether a ref names a change: by its spelling where it says (`!7`), by its row where it does not (`gh#41`). */
export function isChange(live: Live | null, ref: string): boolean {
  if (readTrackerRef(ref)?.kind === 'change') return true
  return live?.rows.get(ref)?.kind === 'change'
}

/** The host's row for a ref, or null where the reading has none. */
export function stateOf(live: Live | null, ref: string): TrackerRow | null {
  return live?.rows.get(ref) ?? null
}

/**
 * Which changes say they deliver an issue — the issue's own `closed-by` links,
 * which the host fills only from a change's own claim. Read, never guessed:
 * this app has no tracker.
 */
export function carriedBy(live: Live | null, ref: string): string[] {
  const row = stateOf(live, ref)
  if (!row || row.kind !== 'issue') return []
  return row.links.filter((link) => link.relation === 'closed-by').map((link) => link.ref)
}

/**
 * Which changes say they deliver only PART of an issue ("Part of #12") — the
 * issue's own `contributedBy` (protocol 2.26.0), which the host fills from a
 * change's own words. Drawn under the issue beside its closers, and never what
 * finishes it: a merged part leaves the issue open, and the step is settled by
 * the issue, not by its parts. Empty from a host before 2.26.0.
 */
export function partsBy(live: Live | null, ref: string): string[] {
  const row = stateOf(live, ref)
  if (!row || row.kind !== 'issue') return []
  const closers = new Set(carriedBy(live, ref))
  return (row.contributedBy ?? []).filter((change) => !closers.has(change))
}

/** The issues a change says it is part of, as the host read its own words (protocol 2.26.0). */
export function partOf(live: Live | null, ref: string): string[] {
  const row = stateOf(live, ref)
  return row?.kind === 'change' ? (row.contributes ?? []) : []
}

/**
 * Every ref this journey would show a state for, in the order it names them,
 * and only the ones a tracker could answer.
 *
 * The host does not read `journeys.json` — the journeys are this app's — so
 * `tracker.get({ epic })` would answer about Kehikot's epic and not about
 * this page. The refs go over by name instead: what the steps carry, what
 * `settledBy` and `blockedBy` name, the refs of its gates, and every ref written into the prose, so
 * that a ref mentioned in a sentence gets the tracker's own link like a card
 * does. A `local#…` gate, or anything else `readTrackerRef` cannot read, is
 * left out: no tracker answers it, and asking would only earn `no-tracker`.
 */
export function refsOf(journey: JourneyView | null): string[] {
  if (!journey) return []
  const named: string[] = []
  const prose = (text: string | undefined) => named.push(...(String(text ?? '').match(REF_IN_PROSE) ?? []))
  prose(journey.lede)
  prose(journey.callout)
  if (journey.plan !== 'elsewhere') {
    for (const step of journey.steps ?? []) {
      named.push(...(step.refs ?? []))
      prose(step.title)
      prose(step.body)
    }
  }
  for (const [ref, answers] of Object.entries(journey.settledBy ?? {})) named.push(ref, ...answers)
  for (const [ref, gates] of Object.entries(journey.blockedBy ?? {})) named.push(ref, ...gates)
  for (const gate of gatesOf(journey)) named.push(...(gate.ref ? [gate.ref] : []), ...(gate.waitsOn ?? []))
  return [...new Set(named)].filter((ref) => readTrackerRef(ref) !== null)
}

/**
 * The changes the reading links to that it holds no row for yet.
 *
 * A step names an issue; the host reads the issue and says which changes
 * claim to close it. Those changes are cards on this page and are in no
 * `refs` array, so their own rows are a second question — asked once, for
 * exactly these.
 */
export function unreadLinks(live: Live): string[] {
  const out = new Set<string>()
  for (const row of live.rows.values()) {
    for (const ref of [...carriedBy(live, row.ref), ...partsBy(live, row.ref)]) {
      if (!live.rows.has(ref) && !live.missing.has(ref) && readTrackerRef(ref)) out.add(ref)
    }
  }
  return [...out]
}

/**
 * Put one or more `tracker.get` answers together into what the page holds.
 *
 * More than one because a journey can name more refs than one question may
 * carry, and because the carried-in changes are asked for after their issues.
 * A row answered later wins over a `missing` from earlier: it is the newer
 * news about the same ref. `at` is the newest the host gave.
 */
export function readingOf(answers: readonly TrackerReading[]): Live {
  const rows = new Map<string, TrackerRow>()
  const missing = new Map<string, TrackerReading['missing'][number]['reason']>()
  const sources = new Map<string, TrackerReading['sources'][number]>()
  let at: string | null = null
  for (const answer of answers) {
    if (answer.at && (!at || Date.parse(answer.at) > Date.parse(at))) at = answer.at
    for (const source of answer.sources) sources.set(`${source.tracker} ${source.host} ${source.repo}`, source)
    for (const row of answer.rows) {
      rows.set(row.ref, row)
      missing.delete(row.ref)
    }
    for (const gap of answer.missing) if (!rows.has(gap.ref)) missing.set(gap.ref, gap.reason)
  }
  return { at, rows, missing, sources: [...sources.values()] }
}

/**
 * A new reading, with what the reading before knew kept where the new one only
 * says `pending`.
 *
 * While the host reads the trackers again it answers `tracker.get` at once, and
 * every ref it has not got to yet comes back `pending`. Drawn as it arrived,
 * that took the state off every card in the middle of each read and put it
 * back at the end (#39). A row the page already had is still the best thing
 * known about that ref, so it stays until a newer row replaces it. A ref the
 * new reading says is gone (`not-found`, `no-tracker`, `failed`) is not held
 * over: that is an answer. Pure; with no reading before, the new one as it came.
 */
export function heldOver(before: Live | null, next: Live): Live {
  if (!before) return next
  const rows = new Map(next.rows)
  const missing = new Map(next.missing)
  for (const [ref, reason] of next.missing) {
    const had = before.rows.get(ref)
    if (reason !== 'pending' || !had) continue
    rows.set(ref, had)
    missing.delete(ref)
  }
  return {
    at: next.at ?? before.at,
    rows,
    missing,
    sources: next.sources.length ? next.sources : before.sources,
  }
}

/**
 * The cards a step draws, in the order it draws them.
 *
 * An issue first, then the changes the tracker itself attaches to it (those that
 * close it, then those that are only part of it), then any
 * change the step named that no issue carried in. A change drawn twice is a
 * reader counting the same work twice.
 *
 * Exported because two things have to agree on it exactly: the cards this
 * block draws, and the references a pick of this step puts on the canvas.
 * `Picking` in `app.tsx` picks every step at once and must send the same list
 * each step's own tick would, or the whole-journey press would leave half the
 * steps drawn as partly picked — the union of `step.refs` is not it, because
 * the tracker's carried-in changes are cards and are in no `refs` array.
 */
export function cardsUnder(live: Live | null, refs: readonly string[]): { ref: string; under: boolean }[] {
  const issues = refs.filter((ref) => !isChange(live, ref))
  const loose = refs.filter((ref) => isChange(live, ref))
  const claimed = new Set<string>()
  const drawn: { ref: string; under: boolean }[] = []
  for (const issue of issues) {
    drawn.push({ ref: issue, under: false })
    /* Its closers, then the changes that are only part of it (protocol 2.26.0); `partsBy` leaves out a closer. */
    for (const change of [...carriedBy(live, issue), ...partsBy(live, issue)]) {
      claimed.add(change)
      drawn.push({ ref: change, under: true })
    }
  }
  for (const change of loose) if (!claimed.has(change)) drawn.push({ ref: change, under: false })
  return drawn
}

/**
 * Which of the badge's five faces a sighting wears, as one word.
 *
 * `unseen` is not a state and is returned for the absence of a sighting, which
 * is why this takes a `TrackerRow | null` rather than a `TrackerRow`: the caller
 * cannot forget the case, because the case is in the type.
 */
export type Tone = 'open' | 'merged' | 'closed' | 'draft' | 'unseen'

export function toneOf(seen: TrackerRow | null): Tone {
  if (!seen) return 'unseen'
  if (seen.state === 'merged') return 'merged'
  if (seen.state === 'closed') return 'closed'
  if (seen.draft) return 'draft'
  return 'open'
}
