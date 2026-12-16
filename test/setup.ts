/* The shared test preload (protocol 2.104.0): the running app's environment never reaches a test. */
import 'kehikot-module-protocol/testing/setup'

import { GlobalRegistrator } from '@happy-dom/global-registrator'

/**
 * A document, for the tests that render one.
 *
 * Registered globally rather than per-file because half the value of these
 * tests is that they run the real components — the words on screen are the
 * thing being asserted, and a fake renderer would let a component say something
 * different from what it says in a browser.
 */
GlobalRegistrator.register()

/**
 * No case waits out the client's own deadline for an answer.
 *
 * Most cases leave a question to the host unanswered (a tracker read, `content.changed`, a pick),
 * and the client refuses it as `silent` after `ANSWER_WITHIN_MS`, whereupon the page SAYS so on the
 * shared line. The whole suite is one process and one page module, so on a runner slow enough to
 * outlast that deadline (macOS CI: about 14s) a timer left by an early case fired in a later one and
 * replaced the sentence it was reading. A case that wants a silent host passes its own `within`,
 * which this leaves alone.
 */
/* `ANSWER_WITHIN_MS` of the protocol's client, spelled here because importing it would load the client before the document exists. */
const ANSWER_WITHIN_MS = 12_000
const realSetTimeout = globalThis.setTimeout
globalThis.setTimeout = ((handler: TimerHandler, delay?: number, ...rest: unknown[]) =>
  realSetTimeout(handler, delay === ANSWER_WITHIN_MS ? delay * 1000 : delay, ...rest)) as typeof setTimeout

/* No case asks a real host which module runs work per issue (`services.find` would otherwise go to
   the protocol's default origins: the person's running app). Nothing provides it unless a case
   stands one in. */
/* Imported here, after the document exists: a static import would be hoisted above it. */
const { WORK } = await import('../work.ts')
WORK.find = async () => null

/* A blip is not an outage (protocol 2.183.0): the page asks again quietly and says down only after 10 s. These tests
   are about what the page shows once its server IS down, so here it is down at the first failure; the quiet retries
   are the protocol's own to test. */
/* Imported here, after the DOM above is registered: a static import is hoisted above it. */
const { standingRules } = await import('kehikot-module-protocol/client')
standingRules({ retries: [], downAfterMs: 0 })
