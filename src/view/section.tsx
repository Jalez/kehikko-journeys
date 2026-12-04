import { useEffect, useState, useSyncExternalStore } from 'react'
import { Check, MessageSquare, Pause, Play, RotateCcw, type LucideIcon } from 'lucide-react'
import { Cover, useServerStanding } from 'kehikot-module-protocol/client/react'

import { Button } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/input.tsx'

import { coverOf } from '../app.tsx'
import { outcomesOf } from '../doneWhen.ts'
import { roleOf } from '../gates.ts'
import {
  addressOpener,
  canOpenConversation,
  canStart,
  closeWithLine,
  getSnapshot,
  grow,
  openConversation,
  reopenStep,
  retry,
  sayDrawn,
  sayLoading,
  sectionIndex,
  setAsideStep,
  startStep,
  startingStep,
  subscribe,
} from '../journeys.ts'
import type { Step } from '../kinds.ts'
import { LINE_MOST, asideOf, markOf } from '../life.ts'
import { stateOf } from '../live/lookup.ts'
import { conversationOf, turnSaid, type Shown } from '../section.ts'
import { DoneWhen } from './doneWhen.tsx'
import { Ref } from './prose.tsx'
import { ReadingProvider, useReading } from './reading.tsx'
import { StateBadge } from './state-badge.tsx'

/**
 * One section of a step's own page (`src/section.ts`): what a host frames at a section's view, beside the step's
 * record. Compact — a host gives a section a short box — and quiet: it draws its one part of the step and nothing
 * of the page around it. Every press is the page's own press, through the same store, and is said on the line at
 * its foot. Nothing here scrolls, focuses or moves anything: a focus inside a frame can scroll the host's page to
 * bring the frame into view, so no field here takes focus by itself.
 */
export function SectionPage() {
  const state = useSyncExternalStore(subscribe, getSnapshot)
  useEffect(grow)
  const server = useServerStanding()
  const cover = coverOf(state, server)
  const section = state.section
  const index = sectionIndex()
  const step = index >= 0 ? (state.journey?.steps[index] ?? null) : null
  const known = state.journey !== null || state.trouble !== null || (state.unwritten !== null && state.unwritten === state.epic)
  const drawn = state.where !== 'listening' && (cover !== null || known)
  useEffect(() => {
    if (drawn) sayDrawn()
    else sayLoading()
  }, [drawn])
  if (!section) return null

  return (
    <ReadingProvider
      value={{
        live: state.live,
        work: state.work,
        journey: state.journey,
        framed: state.framed,
        withheld: state.withheld,
        marks: state.marks,
        hidden: state.hidden,
        unfolded: state.unfolded,
        openAddress: addressOpener(),
        starting: { can: canStart(), busy: startingStep() },
      }}
    >
      <div data-kehikot-page data-section={section.id} className="w-full px-2 py-1.5 text-xs leading-5">
        {cover && cover !== 'no-epic' ? (
          <Cover state={cover} name="Journeys" onRetry={() => void retry()} />
        ) : state.trouble ? (
          <p className="text-muted-foreground">{state.trouble}</p>
        ) : !step ? (
          known ? (
            <p data-section-gone className="text-muted-foreground">
              This step is no longer in {section.epic}.
            </p>
          ) : null
        ) : (
          <Body section={section} step={step} index={index} state={state} />
        )}
        <p aria-live="polite" data-section-said className="min-h-0 text-muted-foreground [overflow-wrap:anywhere] empty:hidden">
          {state.said}
        </p>
      </div>
    </ReadingProvider>
  )
}

type Snapshot = ReturnType<typeof getSnapshot>

function Body({ section, step, index, state }: { section: Shown; step: Step; index: number; state: Snapshot }) {
  if (section.id === 'actions') return <Actions step={step} index={index} state={state} />
  if (section.id === 'whose-turn') return <WhoseTurn state={state} />
  if (section.id === 'done-when') return <DoneWhenSection step={step} index={index} />
  return <Links step={step} />
}

/** One press of the actions: a name, the same name when it is folded to its icon. */
interface Press {
  name: string
  icon: LucideIcon
  title: string
  press: () => void
  disabled?: boolean
}

/**
 * Every action on the step, at the top: Start, or Open its conversation once it has one; Set aside or Resume; Close
 * with a line or Reopen. Below 16rem the words fold away and each press is its icon, under the same name.
 */
function Actions({ step, index, state }: { step: Step; index: number; state: Snapshot }) {
  const [closing, setClosing] = useState(false)
  const [line, setLine] = useState('')
  const closed = markOf(step) !== null
  const aside = asideOf(step) !== null
  const conversation = conversationOf(state.status)
  const presses: Press[] = []
  if (conversation && canOpenConversation()) {
    presses.push({ name: 'Open its conversation', icon: MessageSquare, title: 'Shows the conversation started for this step.', press: () => openConversation(conversation) })
  } else if (!closed && canStart()) {
    presses.push({ name: 'Start', icon: Play, title: 'Have an agent begin it. Kehikot shows everything it would be told, and asks first.', press: () => void startStep(index), disabled: startingStep() === index + 1 })
  }
  if (!closed) {
    presses.push(
      aside
        ? { name: 'Resume', icon: Play, title: 'Take it up again.', press: () => void setAsideStep(index, false) }
        : { name: 'Set aside', icon: Pause, title: 'Nobody’s turn, for now. Resume brings it back.', press: () => void setAsideStep(index, true) },
    )
  }
  presses.push(
    closed
      ? { name: 'Reopen', icon: RotateCcw, title: 'Open it again.', press: () => void reopenStep(index) }
      : { name: 'Close with a line', icon: Check, title: 'Done, in a line of your words. Reopen brings it back.', press: () => setClosing(true) },
  )

  if (closing && !closed) {
    return (
      <form
        data-section-close
        className="flex flex-wrap items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          void closeWithLine(index, line).then((kept) => {
            if (!kept) return
            setLine('')
            setClosing(false)
          })
        }}
      >
        <Input
          value={line}
          maxLength={LINE_MOST}
          aria-label={`Why step ${index + 1} is done, in a line`}
          placeholder="merged in !81 · not needed after all"
          className="h-6 min-w-0 flex-[1_1_8rem] text-xs"
          onChange={(event) => setLine(event.target.value)}
        />
        <Button type="submit" variant="outline" size="container" disabled={!line.trim()}>
          Close
        </Button>
        <Button type="button" variant="ghost" size="container" onClick={() => setClosing(false)}>
          Cancel
        </Button>
      </form>
    )
  }

  return (
    <div data-section-actions className="flex flex-wrap gap-1">
      {presses.map(({ name, icon: Icon, title, press, disabled }) => (
        <Button key={name} type="button" variant="outline" size="container" aria-label={name} title={`${name}: ${title}`} disabled={disabled} data-action={name} onClick={press}>
          <Icon aria-hidden="true" className="size-3.5" />
          <span data-action-name className="hidden @min-[16rem]/container:inline">
            {name}
          </span>
        </Button>
      ))}
      {closed && <span className="basis-full text-muted-foreground [overflow-wrap:anywhere]">{markOf(step)?.says ? `Closed: ${markOf(step)?.says}` : 'Closed.'}</span>}
      {aside && <span className="basis-full text-muted-foreground">Set aside: nobody’s turn, for now.</span>}
    </div>
  )
}

/** Whose turn it is, only where there is more to say than the host's pill: why it stopped, while it needs the person. */
function WhoseTurn({ state }: { state: Snapshot }) {
  const said = turnSaid(state.status)
  if (!said) return <div data-section-quiet />
  return (
    <div data-section-turn className="grid gap-0.5">
      {said.why && <p className="[overflow-wrap:anywhere]">{said.why}</p>}
      {said.run && <p className="text-muted-foreground [overflow-wrap:anywhere]">{said.run}</p>}
    </div>
  )
}

/** What the step is done by, with its ticks; "edit" opens the list to add to, reword and reorder. */
function DoneWhenSection({ step, index }: { step: Step; index: number }) {
  const [editing, setEditing] = useState(false)
  const none = outcomesOf(step).length === 0
  return (
    <div data-section-done-when className="[&_[data-done-when]]:mt-0 [&_[data-done-when]]:ml-0 [&_[data-done-when]>h4]:hidden">
      {none && !editing ? <p className="text-muted-foreground">Nothing says when it is done yet.</p> : <DoneWhen step={step} index={index} editing={editing} />}
      <Button type="button" variant="ghost" size="container" className="mt-0.5 h-5 px-1.5 text-muted-foreground" aria-pressed={editing} onClick={() => setEditing((was) => !was)}>
        {editing ? 'done' : none ? 'add' : 'edit'}
      </Button>
    </div>
  )
}

const ROLE_SAID = { 'prior-art': 'prior art', related: 'related' } as const

/** The issues and changes the step names, each with where its tracker says it stands. */
function Links({ step }: { step: Step }) {
  const { live } = useReading()
  const refs = (step.refs ?? []).filter((ref): ref is string => typeof ref === 'string' && ref.length > 0)
  if (!refs.length) return <p className="text-muted-foreground">No issue or change is linked yet.</p>
  return (
    <ul data-section-links className="grid gap-0.5">
      {refs.map((ref) => {
        const role = roleOf(step, ref)
        return (
          <li key={ref} data-link={ref} className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            <Ref refName={ref} />
            <StateBadge refName={ref} seen={stateOf(live, ref)} />
            {role !== 'delivers' && <span className="text-muted-foreground">{ROLE_SAID[role]}</span>}
            {stateOf(live, ref)?.title && <span className="min-w-0 basis-full truncate text-muted-foreground">{stateOf(live, ref)?.title}</span>}
          </li>
        )
      })}
    </ul>
  )
}
