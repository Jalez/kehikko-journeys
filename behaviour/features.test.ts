import { canvasSteps, conversationSteps } from './steps-canvas.tsx'
import { describe, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { runFeatures } from 'kehikot-module-protocol/testing/gherkin'

import { agentLifeSteps, agentReadSteps, agentWriteSteps } from './steps-agent.ts'
import { givenSteps } from './steps-given.ts'
import { kindsSteps } from './steps-kinds.ts'
import { doneWhenSteps, readingSteps, writingSteps } from './steps-page.ts'
import { JourneysWorld } from './world.ts'

/**
 * The hand-written features in this folder, run end to end against the real Journeys (`world.ts`). Every scenario
 * names the use cases it covers (`docs/use-cases.md`); a use case with none is on `uncovered.json`, which only
 * shrinks. Fails on a sentence with no definition or more than one, and on a definition no feature uses.
 */
const features = readdirSync(import.meta.dir)
  .filter((name) => name.endsWith('.feature'))
  .sort()
  .map((name) => ({ file: `behaviour/${name}`, text: readFileSync(join(import.meta.dir, name), 'utf8') }))

const known = [...readFileSync(join(import.meta.dir, '..', 'docs', 'use-cases.md'), 'utf8').matchAll(/\*\*(UC-JOURNEYS-\d+)\*\*/g)].map((one) => one[1]!)
const uncovered = JSON.parse(readFileSync(join(import.meta.dir, 'uncovered.json'), 'utf8')) as string[]

runFeatures({
  features,
  steps: [...canvasSteps, ...conversationSteps, ...givenSteps, ...readingSteps, ...writingSteps, ...doneWhenSteps, ...kindsSteps, ...agentWriteSteps, ...agentLifeSteps, ...agentReadSteps],
  world: async () => new JourneysWorld().start(),
  runner: { describe, test },
  useCases: { known, uncovered },
  main: process.env.GITHUB_REF_NAME === 'main',
})
