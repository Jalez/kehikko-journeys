import { useState } from 'react'

import { Button } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/input.tsx'

import { answerAsk, closeWithLine, dropWithLine, makeEpicOfIt, moveOutStep, putAwayChange, reopenStep, setAsideStep, takeBackChange } from '../journeys.ts'
import { askOn } from '../asks.ts'
import { planStepIds } from '../part.ts'
import type { JourneyView, Step } from '../kinds.ts'
import { LINE_MOST, asideOf, isAlone, markOf, type ChangeView } from '../life.ts'
import { useReading } from './reading.tsx'

/**
 * A step's life on the page (`src/life.ts`): what a closed or set-aside step says under its title, with
 * the one press that undoes it, and the step's other presses — Close with a line, Set aside, Move out,
 * Drop with a line — folded under its "more" until asked for. Every press is one write; the line under
 * the page says what came of it. Nothing here scrolls, focuses or moves the page.
 */

const ALONE = '\u0000alone'

/** Closed with its line and Reopen; set aside and Resume. Nothing for a step that is neither. */
export function LifeLine({ step, index }: { step: Step; index: number }) {
  const mark = markOf(step)
  const aside = asideOf(step)
  if (!mark && !aside) return null
  return (
    <p data-life={mark ? 'closed' : 'aside'} className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground @min-[26rem]/container:ml-[2.1rem]">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span aria-hidden="true">{mark ? '✓ ' : '‖ '}</span>
        {mark ? (mark.says ? `Closed: ${mark.says}` : 'Closed.') : 'Set aside: nobody’s turn, for now.'}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="container"
        className="h-5 px-1.5 text-xs text-muted-foreground"
        aria-label={`${mark ? 'Reopen' : 'Resume'} step ${index + 1}`}
        onClick={() => void (mark ? reopenStep(index) : setAsideStep(index, false))}
      >
        {mark ? 'Reopen' : 'Resume'}
      </Button>
    </p>
  )
}

/**
 * A step's conversation says it is done (`im_done`): its line, with Close (closed with that line) and Not yet.
 * The same ask is the person's Inbox item; answered either way, it goes from both at once.
 */
export function AskLine({ index }: { index: number }) {
  const { journey } = useReading()
  if (!journey) return null
  const ask = askOn(journey.asks, journey.slug, planStepIds(journey.steps)[index] ?? '')
  if (!ask) return null
  return (
    <p data-ask={ask.id} className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground @min-[26rem]/container:ml-[2.1rem]">
      <span className="min-w-0 [overflow-wrap:anywhere]">Its conversation says it is done: {ask.line}</span>
      <Button type="button" variant="outline" size="container" className="h-5 px-1.5 text-xs" aria-label={`Close step ${index + 1}`} title="Close it with that line. Reopen brings it back." onClick={() => void answerAsk(ask.id, 'close')}>
        Close
      </Button>
      <Button type="button" variant="ghost" size="container" className="h-5 px-1.5 text-xs text-muted-foreground" aria-label={`Not yet: step ${index + 1} stays open`} title="It stays open, and its conversation is told." onClick={() => void answerAsk(ask.id, 'not-yet')}>
        Not yet
      </Button>
    </p>
  )
}

type Mode = 'menu' | 'close' | 'drop' | 'move'

/** The step's other presses, opened from its "more". `onDone` folds them again once a press was kept. */
export function LifeActions({ step, index, onDone }: { step: Step; index: number; onDone: () => void }) {
  const { others = [] } = useReading()
  const [mode, setMode] = useState<Mode>('menu')
  const [line, setLine] = useState('')
  const [to, setTo] = useState('')
  const closed = markOf(step) !== null
  const aside = asideOf(step) !== null
  const done = (kept: boolean) => {
    if (!kept) return
    setLine('')
    setMode('menu')
    onDone()
  }
  const small = 'h-6 px-2 text-xs'

  if (mode === 'close' || mode === 'drop') {
    return (
      <ReasonForm mode={mode} index={index} line={line} setLine={setLine} done={done} cancel={() => setMode('menu')} />
    )
  }

  if (mode === 'move') {
    return (
      <form
        data-life-form="move"
        className="mt-1.5 flex flex-wrap items-center gap-1.5 @min-[26rem]/container:ml-[2.1rem]"
        onSubmit={(event) => {
          event.preventDefault()
          if (!to) return
          void moveOutStep(index, to === ALONE ? { alone: true } : { slug: to }).then(done)
        }}
      >
        <select
          value={to}
          aria-label={`Where step ${index + 1} moves to`}
          className="h-7 min-w-0 flex-[1_1_12rem] rounded-md border bg-background px-1.5 text-sm"
          onChange={(event) => setTo(event.target.value)}
        >
          <option value="">Move to…</option>
          {others.map((one) => (
            <option key={one.slug} value={one.slug}>
              {one.title}
            </option>
          ))}
          <option value={ALONE}>Stand alone, in no epic</option>
        </select>
        <Button type="submit" variant="outline" size="container" className={small} disabled={!to}>
          Move
        </Button>
        <Button type="button" variant="ghost" size="container" className={small} onClick={() => setMode('menu')}>
          cancel
        </Button>
      </form>
    )
  }

  return (
    <div data-life-menu className="mt-1.5 flex flex-wrap gap-1 @min-[26rem]/container:ml-[2.1rem]">
      {!closed && (
        <Button type="button" variant="outline" size="container" className={small} title="Done, in a line of your words. Reopen brings it back." onClick={() => setMode('close')}>
          Close…
        </Button>
      )}
      {!closed && !aside && (
        <Button type="button" variant="outline" size="container" className={small} title="Nobody’s turn, for now. Resume brings it back." onClick={() => void setAsideStep(index, true).then(done)}>
          Set aside
        </Button>
      )}
      <Button type="button" variant="outline" size="container" className={small} title="To another epic, or to stand alone. You can take it back." onClick={() => setMode('move')}>
        Move…
      </Button>
      <Button type="button" variant="outline" size="container" className={small} title="Take it out of the journey, with a line saying why." onClick={() => setMode('drop')}>
        Drop…
      </Button>
    </div>
  )
}

/** "This step stands alone", with Make an epic of it. Nothing for a journey that is an epic. */
export function StandsAlone({ journey }: { journey: JourneyView }) {
  if (!isAlone(journey)) return null
  return (
    <p data-alone className="mt-2 flex flex-wrap items-baseline gap-x-2 text-[0.82rem] text-muted-foreground">
      <span>A step standing alone, in no epic.</span>
      <Button type="button" variant="ghost" size="container" className="h-6 px-2 text-xs" title="Its work grew into several steps: it becomes an epic, and its conversation manages it. You can take it back while nothing has happened in it." onClick={() => void makeEpicOfIt()}>
        Make an epic of it
      </Button>
    </p>
  )
}

/**
 * The moves and made epics that can be taken back: an agent's until it is taken back or put away, and the
 * person's own just after they made it. Below the steps, never above them, and gone at once when answered.
 */
export function Changes({ journey }: { journey: JourneyView }) {
  const { ownChange } = useReading()
  const offered: ChangeView[] = (journey.changes ?? []).filter((one) => !one.seen)
  if (ownChange && !offered.some((one) => one.id === ownChange.id)) offered.push(ownChange)
  if (!offered.length) return null
  return (
    <ul data-changes aria-label="Changes you can take back" className="mt-3 grid gap-1 text-[0.82rem] text-muted-foreground">
      {offered.map((one) => (
        <li key={one.id} data-change={one.id} className="flex flex-wrap items-baseline gap-x-2">
          <span className="min-w-0 [overflow-wrap:anywhere]">{one.said}</span>
          <Button type="button" variant="ghost" size="container" className="h-6 px-2 text-xs" onClick={() => void takeBackChange(one.id)}>
            Take back
          </Button>
          <Button type="button" variant="ghost" size="container" className="h-6 px-1.5 text-xs" aria-label={`Put away: ${one.said}`} title="Put it away. It stays as it is." onClick={() => void putAwayChange(one.id)}>
            ×
          </Button>
        </li>
      ))}
    </ul>
  )
}

function ReasonForm({ mode, index, line, setLine, done, cancel }: {
  mode: 'close' | 'drop'
  index: number
  line: string
  setLine: (value: string) => void
  done: (kept: boolean) => void
  cancel: () => void
}) {
  const small = 'h-6 px-2 text-xs'
  const verb = mode === 'close' ? 'Close' : 'Drop'
  return (
    <form
      data-life-form={mode}
      className="mt-1.5 flex flex-wrap items-center gap-1.5 @min-[26rem]/container:ml-[2.1rem]"
      onSubmit={(event) => {
        event.preventDefault()
        void (mode === 'close' ? closeWithLine(index, line) : dropWithLine(index, line)).then(done)
      }}
    >
      <Input
        value={line}
        maxLength={LINE_MOST}
        aria-label={mode === 'close' ? `Why step ${index + 1} is done, in a line` : `Why step ${index + 1} is dropped, in a line`}
        placeholder={mode === 'close' ? 'merged in !81 · not needed after all' : 'why it is not wanted'}
        className="h-7 min-w-0 flex-[1_1_12rem] text-sm"
        onChange={(event) => setLine(event.target.value)}
      />
      <Button type="submit" variant="outline" size="container" className={small} disabled={!line.trim()}>
        {verb}
      </Button>
      <Button type="button" variant="ghost" size="container" className={small} onClick={cancel}>
        cancel
      </Button>
      {mode === 'drop' && <span className="w-full text-xs text-muted-foreground">It goes from the journey, and its conversation is stopped and told why.</span>}
    </form>
  )
}
