import type { Live } from '../kinds.ts'
import { stateOf, toneOf, type Tone } from '../live/lookup.ts'

/**
 * A card and the changes the tracker hangs under it, as one fold.
 *
 * Built from what `cardsUnder` draws and what the filter kept. A change kept
 * under an issue the filter hid is not orphaned under the wrong parent: it
 * becomes a bundle of its own, drawn as a loose change, because the issue it
 * would have been indented under is not on the page.
 */
export interface Bundle {
  ref: string
  under: string[]
}

export function bundlesOf(
  drawn: readonly { ref: string; under: boolean }[],
  kept: readonly { ref: string; under: boolean }[] = drawn,
): Bundle[] {
  const keep = new Set(kept)
  const out: Bundle[] = []
  let owner: Bundle | null = null
  for (const card of drawn) {
    if (!card.under) {
      owner = keep.has(card) ? { ref: card.ref, under: [] } : null
      if (owner) out.push(owner)
    } else if (keep.has(card)) {
      if (owner) owner.under.push(card.ref)
      else out.push({ ref: card.ref, under: [] })
    }
  }
  return out
}

const TALLY: { tone: Tone; word: string }[] = [
  { tone: 'open', word: 'open' },
  { tone: 'draft', word: 'draft' },
  { tone: 'merged', word: 'merged' },
  { tone: 'closed', word: 'closed' },
  { tone: 'unseen', word: 'not seen' },
]

/**
 * One line standing for the changes under a folded issue: "3 changes · 2
 * merged · 1 closed". Every change the filter kept is counted, folded or not —
 * a fold hides the cards and never the fact of them.
 */
export function foldSummary(live: Live | null, changes: readonly string[]): string {
  const tones = changes.map((ref) => toneOf(stateOf(live, ref)))
  const parts = [`${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`]
  for (const { tone, word } of TALLY) {
    const n = tones.filter((t) => t === tone).length
    if (n) parts.push(`${n} ${word}`)
  }
  return parts.join(' · ')
}
