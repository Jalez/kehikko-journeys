import { useEffect, useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/input.tsx'
import { Textarea } from '@/components/ui/textarea.tsx'

import { callServiceFor, canStart, saveStep, startWhy } from '../journeys.ts'
import {
  EPIC_FIELDS,
  STEP_FIELDS,
  closeDraft,
  draftSnapshot,
  lastChange,
  prepare,
  readProposed,
  shown,
  startFields,
  startSteps,
  subscribeDraft,
  takeBack,
  typeField,
  useAgent,
  type Field,
  type Fields,
  type Open,
} from '../draft.ts'

/**
 * A draft (protocol 2.126.0, `src/draft.ts`): a box saying what it is, its fields, and Start (makes it as written) with
 * "Prepare with an agent" beside it. An agent preparing it proposes fields through Journeys' door; each field says when
 * what it shows is the agent's, with Take back, and what the agent wrote when the person has typed something else, with
 * Use it. The conversation itself is shown by Kehikot beneath this container. Close throws the draft away and says so.
 * Nothing here scrolls or moves focus: what arrives fills the fields where they are.
 */

const READ_EVERY_MS = 2000

const LABELS: Record<Field, string> = {
  title: 'Title',
  body: 'What it is',
  kind: 'Kind of work',
  doneWhen: 'Done when (one per line)',
  needs: 'What it needs (one per line)',
  refs: 'Refs (one per line)',
  steps: 'Steps (one per line: title — what it is)',
  words: 'For the epic’s manager',
}

const asLines = (value: unknown): string => (Array.isArray(value) ? value.map((one) => (typeof one === 'string' ? one : `${(one as { title: string }).title}${(one as { body?: string }).body ? ` — ${(one as { body: string }).body}` : ''}`)).join('\n') : String(value ?? ''))
const fromLines = (field: Field, text: string): Fields[Field] => {
  if (field === 'steps') {
    return text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [title, ...rest] = line.split(' — ')
        return { title: title!.trim(), body: rest.join(' — ').trim() }
      })
  }
  if (field === 'doneWhen' || field === 'needs' || field === 'refs') return text.split('\n').map((line) => line.trim()).filter(Boolean)
  return text
}

export function useDraft() {
  return useSyncExternalStore(subscribeDraft, draftSnapshot)
}

export function DraftBox({ journeyTitle }: { journeyTitle: string }) {
  const { open } = useDraft()
  /* While an agent prepares it, what it proposed is read again every two seconds; nothing on screen moves for it. */
  const reading = open?.preparing === 'on'
  useEffect(() => {
    if (!reading) return
    void readProposed()
    const timer = setInterval(() => void readProposed(), READ_EVERY_MS)
    return () => clearInterval(timer)
  }, [reading, open?.id])
  if (!open) return null
  const fields = open.kind === 'step' ? STEP_FIELDS : EPIC_FIELDS
  const what = open.kind === 'step' ? `A new step for “${journeyTitle}”.` : `The next steps of “${journeyTitle}”.`
  const startable = open.kind === 'step' ? startFields(open).title !== '' : startSteps(open).length > 0
  const can = canStart()
  return (
    <section data-draft={open.id} data-draft-kind={open.kind} className="mt-2 rounded-md border p-2.5">
      <p className="text-[0.85rem] leading-6">
        {what} <span className="text-muted-foreground">Nothing exists until you press Start.</span>
      </p>
      {fields.map((field) => (
        <DraftField key={field} open={open} field={field} />
      ))}
      <span className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" size="container" data-draft-start disabled={!startable} onClick={() => void start(open)}>
          Start
        </Button>
        <Button
          type="button"
          variant="outline"
          size="container"
          data-draft-prepare
          disabled={!can || open.preparing !== 'no'}
          title={can ? 'Kehikot asks you which agent, and starts a conversation that only reads the project and fills these fields.' : (startWhy() ?? undefined)}
          onClick={() => void prepare(callServiceFor, journeyTitle)}
        >
          {open.preparing === 'on' ? 'An agent is preparing it' : open.preparing === 'asking' ? 'Asking Kehikot…' : 'Prepare with an agent'}
        </Button>
        <Button type="button" variant="ghost" size="container" data-draft-close className="text-muted-foreground" onClick={() => void closeDraft(callServiceFor)}>
          Close
        </Button>
      </span>
      {open.said && (
        <p data-draft-said className="mt-1 text-[0.8rem] text-muted-foreground">
          {open.said}
        </p>
      )}
    </section>
  )
}

function DraftField({ open, field }: { open: Open; field: Field }) {
  const it = shown(open, field)
  const change = lastChange(open, field)
  const lines = field !== 'title' && field !== 'kind'
  const value = asLines(it.value)
  const id = `draft-${open.id}-${field}`
  return (
    <div className="mt-2" data-draft-field={field} data-draft-by={it.by}>
      <label htmlFor={id} className="text-[0.8rem] text-muted-foreground">
        {LABELS[field]}
      </label>
      {lines ? (
        <Textarea id={id} value={value} rows={field === 'body' || field === 'steps' ? 4 : 2} onChange={(event) => typeField(field, fromLines(field, event.target.value) as never)} />
      ) : (
        <Input id={id} value={value} onChange={(event) => typeField(field, fromLines(field, event.target.value) as never)} />
      )}
      {it.by === 'agent' && change && (
        <p className="text-[0.75rem] text-muted-foreground">
          The agent wrote this.{' '}
          <button type="button" data-draft-take-back={change.id} className="underline" onClick={() => void takeBack(change.id)}>
            Take back
          </button>
        </p>
      )}
      {it.by === 'person' && it.agent !== null && asLines(it.agent) !== value && (
        <p className="text-[0.75rem] text-muted-foreground" data-draft-agent-wrote>
          The agent wrote: {asLines(it.agent).slice(0, 300)}{' '}
          <button type="button" className="underline" onClick={() => useAgent(field)}>
            Use it
          </button>
        </p>
      )}
    </div>
  )
}

/** Start: made as written, through the page's own save; the draft then goes, and the conversation preparing it stops. */
async function start(open: Open): Promise<void> {
  if (open.kind === 'step') {
    const fields = startFields(open)
    await saveStep(open.position, fields, { part: open.forPart })
  } else {
    let at = open.position
    for (const step of startSteps(open)) await saveStep(at++, step)
  }
  await closeDraft(callServiceFor, open.kind === 'step' ? 'The step was made as written.' : 'The steps were made as written.')
}
