import { useState } from 'react'
import { LIMITS } from 'kehikot-module-protocol'

import { Button } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/input.tsx'
import { Textarea } from '@/components/ui/textarea.tsx'

import { editKinds, putAwayKinds, setEpicKind, showKinds, takeBackKinds, type State } from '../journeys.ts'
import type { JourneyView } from '../kinds.ts'
import type { ChangeView } from '../life.ts'
import { KIND_NAME_MOST, KIND_WORDS_MOST, KEEPS_MOST, keepsOf, type WorkKind } from '../workKinds.ts'

/**
 * Settings › Kinds (#75): the project's kinds of work, a table to edit. Each kind is a name, the words a step's
 * conversation is told first, and the Done when a step of it is done by when it has none of its own. Below the
 * steps and folded until asked for: nothing here moves the page or takes focus by itself. Every press is one
 * edit, kept with its Take back; an agent's edit is offered with Take back until it is taken back or put away.
 */
export function Settings({ kinds, journey }: { kinds: State['kinds']; journey: JourneyView | null }) {
  return (
    <section data-settings className="mt-6 text-[0.85rem] leading-6">
      <Button type="button" variant="ghost" size="container" className="text-muted-foreground" aria-expanded={kinds !== null} data-settings-open onClick={() => void showKinds(kinds === null)}>
        {kinds === null ? 'Settings' : 'Close settings'}
      </Button>
      {kinds && <Kinds kinds={kinds} journey={journey} />}
    </section>
  )
}

function Kinds({ kinds: held, journey }: { kinds: NonNullable<State['kinds']>; journey: JourneyView | null }) {
  const [editing, setEditing] = useState<string | null>(null)
  const offered: ChangeView[] = held.changes.filter((one) => !one.seen)
  if (held.own && !offered.some((one) => one.id === held.own!.id)) offered.push(held.own)
  return (
    <div data-kinds className="mt-1 grid gap-2 rounded border px-2 py-2">
      <h2 className="text-[0.8rem] font-medium tracking-wide text-muted-foreground uppercase">Settings › Kinds</h2>
      <p className="text-xs text-muted-foreground">
        A step made as a kind is told its words first when it starts, and its Done when where it has none of its own.
        {held.kept ? '' : ' These are the four Journeys ships: nothing changes until you edit one.'}
      </p>
      {held.trouble && <p className="text-xs text-muted-foreground">{held.trouble}</p>}
      <ol className="grid gap-1.5">
        {held.kinds.map((kind, at) =>
          editing === kind.id ? (
            <li key={kind.id}>
              <KindForm kind={kind} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <li key={kind.id} data-kind={kind.id} className="grid gap-0.5 border-b pb-1.5">
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-medium">{kind.name}</span>
                <span className="ml-auto flex items-center">
                  <Button type="button" variant="ghost" size="container" aria-label={`Move ${kind.name} up`} disabled={at === 0} onClick={() => void editKinds({ move: kind.id, by: -1 })}>
                    ↑
                  </Button>
                  <Button type="button" variant="ghost" size="container" aria-label={`Move ${kind.name} down`} disabled={at === held.kinds.length - 1} onClick={() => void editKinds({ move: kind.id, by: 1 })}>
                    ↓
                  </Button>
                  <Button type="button" variant="ghost" size="container" aria-label={`Edit ${kind.name}`} onClick={() => setEditing(kind.id)}>
                    edit
                  </Button>
                  <Button type="button" variant="ghost" size="container" aria-label={`Remove ${kind.name}`} onClick={() => void editKinds({ remove: kind.id })}>
                    remove
                  </Button>
                </span>
              </div>
              {kind.words && <p className="text-xs whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{kind.words}</p>}
              {kind.doneWhen.length > 0 && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">Done when: {kind.doneWhen.join(' · ')}</p>}
            </li>
          ),
        )}
      </ol>
      {editing === '' ? (
        <KindForm kind={null} onDone={() => setEditing(null)} />
      ) : (
        <div>
          <Button type="button" variant="outline" size="container" data-kind-add onClick={() => setEditing('')}>
            Add a kind
          </Button>
        </div>
      )}
      {offered.length > 0 && (
        <ul data-kinds-changes aria-label="Edits you can take back" className="grid gap-1 text-xs text-muted-foreground">
          {offered.map((one) => (
            <li key={one.id} data-kinds-change={one.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className="min-w-0 [overflow-wrap:anywhere]">{one.said}</span>
              <Button type="button" variant="ghost" size="container" onClick={() => void takeBackKinds(one.id)}>
                Take back
              </Button>
              <Button type="button" variant="ghost" size="container" aria-label={`Put away: ${one.said}`} title="Put it away. It stays as it is." onClick={() => void putAwayKinds(one.id)}>
                ×
              </Button>
            </li>
          ))}
        </ul>
      )}
      {journey && !journey.alone && <EpicKind journey={journey} kinds={held.kinds} />}
    </div>
  )
}

/** A kind written whole: its name, its words and its Done when, one outcome a line. */
function KindForm({ kind, onDone }: { kind: WorkKind | null; onDone: () => void }) {
  const [name, setName] = useState(kind?.name ?? '')
  const [words, setWords] = useState(kind?.words ?? '')
  const [done, setDone] = useState((kind?.doneWhen ?? []).join('\n'))
  return (
    <form
      data-kind-form={kind?.id ?? 'new'}
      className="grid gap-1"
      onSubmit={(event) => {
        event.preventDefault()
        const doneWhen = done.split('\n').map((line) => line.trim()).filter(Boolean)
        void editKinds({ set: { ...(kind ? { id: kind.id } : {}), name, words, doneWhen } }).then((kept) => kept && onDone())
      }}
    >
      <Input aria-label="Name" placeholder="Design check" maxLength={KIND_NAME_MOST} value={name} onChange={(event) => setName(event.target.value)} className="h-7 text-sm" />
      <Textarea aria-label="What its conversation is told first" placeholder="How a step of this kind is done" maxLength={KIND_WORDS_MOST} value={words} onChange={(event) => setWords(event.target.value)} className="min-h-16 text-sm" />
      <Textarea aria-label="Done when, one outcome a line" placeholder="The review is left on the change" maxLength={LIMITS.PLAN_DONE * (LIMITS.PLAN_DONE_TEXT + 1)} value={done} onChange={(event) => setDone(event.target.value)} className="min-h-12 text-sm" />
      <div className="flex gap-1">
        <Button type="submit" variant="outline" size="container" disabled={!name.trim()}>
          Save
        </Button>
        <Button type="button" variant="ghost" size="container" onClick={onDone}>
          cancel
        </Button>
      </div>
    </form>
  )
}

/** The kind this epic's steps are made as, and the words every step of it keeps to. */
function EpicKind({ journey, kinds }: { journey: JourneyView; kinds: readonly WorkKind[] }) {
  const [kind, setKind] = useState(journey.kind ?? '')
  const [keeps, setKeeps] = useState(keepsOf(journey))
  return (
    <form
      data-epic-kind
      className="grid gap-1 border-t pt-2"
      onSubmit={(event) => {
        event.preventDefault()
        void setEpicKind(kind, keeps)
      }}
    >
      <label className="flex flex-wrap items-center gap-1.5 text-xs">
        <span>This epic’s steps are made as</span>
        <select aria-label="The kind this epic’s steps are made as" value={kind} className="h-7 rounded-md border bg-background px-1.5 text-sm" onChange={(event) => setKind(event.target.value)}>
          <option value="">no kind</option>
          {kinds.map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </select>
      </label>
      <Textarea aria-label="What every step of this epic keeps to" placeholder="What every step of this epic keeps to" maxLength={KEEPS_MOST} value={keeps} onChange={(event) => setKeeps(event.target.value)} className="min-h-12 text-sm" />
      <div>
        <Button type="submit" variant="outline" size="container">
          Save for this epic
        </Button>
      </div>
    </form>
  )
}
