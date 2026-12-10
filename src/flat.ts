/**
 * A project still in the old flat layout (Jalez/kehikko#684): its journeys are filed by top-level space, so a space
 * below one has no journey of its own until Kehikot moves the project into the tree of spaces. "No journey yet" would
 * be untrue there: the journey is not missing, the project has not moved. Said by the page (`onTree: false` on
 * `/api/journeys` and `/api/subtree`) and by the door's `list_journeys` and `get_journey`, in one place.
 */

/** What the page says where a space has no journey because the project has not moved yet. */
export const STILL_FLAT_SAID =
  'This project is still in the old flat layout, so a space below a top-level space has no journey of its own until the project moves into the tree of spaces. Kehikot moves it when it starts; if a move was refused, its Inbox says why and offers Try again.'

/** What a space without a journey says in such a project, under the sentence above said once for the list. */
export const NOT_MOVED_SAID = 'No journey of its own until the project moves into the tree of spaces.'

/** The same for an agent, with what it can do itself. */
export const STILL_FLAT_FOR_AGENTS = `${STILL_FLAT_SAID} An agent can ask for the move with \`move_to_tree\` on the kehikko door.`
