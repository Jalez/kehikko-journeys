import { useRef, useState } from 'react'
import { LIMITS } from 'kehikot-module-protocol'

import { Button } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/input.tsx'

import { outcomesOf, type Outcome } from '../doneWhen.ts'
import { changeDoneWhen, doneTarget, held, hold } from '../journeys.ts'
import type { Step } from '../kinds.ts'

/**
 * What a step is done by (`doneWhen.ts`): a list to tick, and, with the step open, to add to, reword,
 * reorder and take from. Every press is one change sent to this app's own store and drawn from what it
 * answers.
 *
 * A tick is the person's word about one outcome. It is drawn as a ticked box and nothing more: the
 * step's "done" above is the trackers' and the gates', and never reads it.
 *
 * Words being typed are held like the editor's (`held`), so a reload of the page finds them.
 */
export function DoneWhen({ step, index, editing }: { step: Step; index: number; editing: boolean }) {
  const outcomes = outcomesOf(step)
  if (!outcomes.length && !editing) return null
  return (
    <section data-done-when aria-label={`Step ${index + 1} is done when`} className="mt-2 text-[0.9rem] leading-6 @min-[26rem]/container:ml-[2.1rem]">
      <h4 className="text-xs font-medium text-muted-foreground" title="What says this step is done. Ticking one completes nothing by itself.">
        Done when
      </h4>
      {editing ? <Edit index={index} outcomes={outcomes} /> : <Ticks index={index} outcomes={outcomes} />}
    </section>
  )
}

function Ticks({ index, outcomes }: { index: number; outcomes: Outcome[] }) {
  return (
    <ul className="grid gap-0.5">
      {outcomes.map((one) => (
        <li key={one.id} data-outcome={one.id}>
          <label className="flex items-baseline gap-2">
            <Tick index={index} one={one} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{one.text}</span>
          </label>
        </li>
      ))}
    </ul>
  )
}

function Tick({ index, one, named = false }: { index: number; one: Outcome; named?: boolean }) {
  return (
    <input
      type="checkbox"
      className="size-3.5 shrink-0 translate-y-px accent-primary"
      aria-label={named ? one.text : undefined}
      checked={one.done}
      onChange={(event) => void changeDoneWhen(index, { tick: one.id, done: event.target.checked })}
    />
  )
}

interface Typed {
  add: string
  rows: Record<string, string>
}

function typedIn(text: string | undefined): Typed {
  try {
    const one = JSON.parse(text ?? '') as { add?: unknown; rows?: unknown } | null
    const rows = one?.rows && typeof one.rows === 'object' ? Object.entries(one.rows).filter((row): row is [string, string] => typeof row[1] === 'string') : []
    return { add: typeof one?.add === 'string' ? one.add : '', rows: Object.fromEntries(rows) }
  } catch {
    return { add: '', rows: {} }
  }
}

const NONE = JSON.stringify({ add: '', rows: {} })

function Edit({ index, outcomes }: { index: number; outcomes: Outcome[] }) {
  const target = useRef(doneTarget(index)).current
  const [typed, setTyped] = useState<Typed>(() => typedIn(held(target)?.text))
  const [removing, setRemoving] = useState<string | null>(null)
  /* The newest words, read after a write has answered: more may have been typed since. */
  const newest = useRef(typed)
  const type = (next: Typed) => {
    newest.current = next
    setTyped(next)
    const text = JSON.stringify(next)
    hold(target, text === NONE ? null : { base: NONE, text, aim: `what step ${index + 1} is done by` })
  }
  const rowTyped = (id: string, text: string | null) => {
    const { [id]: _was, ...rows } = newest.current.rows
    type({ ...newest.current, rows: text === null ? rows : { ...rows, [id]: text } })
  }
  const keep = async (one: Outcome) => {
    const text = newest.current.rows[one.id]
    if (text === undefined) return
    if (text.trim() === one.text) return rowTyped(one.id, null)
    if ((await changeDoneWhen(index, { edit: one.id, text })) && newest.current.rows[one.id] === text) rowTyped(one.id, null)
  }
  const add = async () => {
    const text = newest.current.add
    if (!text.trim()) return
    if ((await changeDoneWhen(index, { add: text })) && newest.current.add === text) type({ ...newest.current, add: '' })
  }
  return (
    <div className="mt-1 grid gap-1.5">
      {outcomes.map((one, at) => (
        <div key={one.id} data-outcome={one.id} className="flex flex-wrap items-center gap-1.5">
          <Tick index={index} one={one} named />
          <Input
            aria-label={`Outcome ${at + 1} of step ${index + 1}`}
            className="min-w-[9rem] flex-1"
            maxLength={LIMITS.PLAN_DONE_TEXT}
            value={typed.rows[one.id] ?? one.text}
            onChange={(event) => rowTyped(one.id, event.target.value)}
            onBlur={() => void keep(one)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void keep(one)
            }}
          />
          <span className="flex items-center">
            <Button type="button" variant="ghost" size="container" className="text-muted-foreground" data-outcome-move="up" aria-label={`Move “${one.text}” up`} disabled={at === 0} onClick={() => void changeDoneWhen(index, { move: one.id, by: -1 })}>
              ↑
            </Button>
            <Button type="button" variant="ghost" size="container" className="text-muted-foreground" data-outcome-move="down" aria-label={`Move “${one.text}” down`} disabled={at === outcomes.length - 1} onClick={() => void changeDoneWhen(index, { move: one.id, by: 1 })}>
              ↓
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="container"
              className="text-muted-foreground"
              data-outcome-remove={removing === one.id ? 'sure' : 'ask'}
              aria-label={removing === one.id ? `Remove “${one.text}”, for good` : `Remove “${one.text}”`}
              onBlur={() => setRemoving(null)}
              onClick={() => (removing === one.id ? void changeDoneWhen(index, { remove: one.id }) : setRemoving(one.id))}
            >
              {removing === one.id ? 'remove it' : 'remove'}
            </Button>
          </span>
        </div>
      ))}
      {outcomes.length < LIMITS.PLAN_DONE ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Input
            aria-label={`Add an outcome to step ${index + 1}`}
            placeholder="what is true when it is done"
            className="min-w-[9rem] flex-1"
            maxLength={LIMITS.PLAN_DONE_TEXT}
            value={typed.add}
            onChange={(event) => type({ ...newest.current, add: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void add()
            }}
          />
          <Button type="button" variant="outline" size="container" data-outcome-add onClick={() => void add()}>
            add
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">A step has at most {LIMITS.PLAN_DONE} outcomes.</p>
      )}
    </div>
  )
}
