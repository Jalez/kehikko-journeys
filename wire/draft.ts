/**
 * A draft's stream, shared by the server (`drafts.ts`, `GET /api/draft/events`) and the page (`src/draft.ts`). Kept
 * apart from `drafts.ts` so the page's bundle takes none of the server's imports.
 */

/** The one event a draft's stream says: the draft changed (or the stream just connected); read it again. */
export const DRAFT_EVENT = 'draft'
export const DRAFT_EVENTS_PATH = '/api/draft/events'
