# What Journeys is for

> **Draft for the person to review.** An agent wrote this list from CLAUDE.md, the module's "How to use" (`HELP` in
> `manifest.ts`), the door (`doors.ts`, `stepTools.ts`) and the page; nothing in it has been decided yet. Reword,
> merge, split or strike a line. Every use case gets an end-to-end Gherkin scenario in `behaviour/`, tagged
> `@UC-JOURNEYS-…`; until a use case has one it is in `behaviour/uncovered.json`, which only shrinks.

The use cases, in the person's words, and the ones an agent has. An id is for good: reword a line freely, never reuse
or rename its id. "Covered" means a scenario walks the use case, not that every word of the line is tested.

## Reading a journey

- **UC-JOURNEYS-1** I see the journey of the space I am in, at any depth, Root included: its title, its steps in order, each the step of one of the space's sub-spaces, with the issues and changes it names.
- **UC-JOURNEYS-2** A journey can be a tree: objectives with steps under them, which step waits on which, and phases such as Concepting or Finishing up.
- **UC-JOURNEYS-3** What a step waits on that is not a step (a decision, access, work with no issue, a ref another epic owns) is a gate on it, open until it is marked done; the next step passes over a step a gate holds.
- **UC-JOURNEYS-4** Where every issue and change on a step stands is read from its tracker by Kehikot and shown on the step; Journeys reads no tracker itself.
- **UC-JOURNEYS-5** The footer says how many steps are done or blocked and which step is next.
- **UC-JOURNEYS-6** I read the journeys of every space under the one I am in, nested like the tree, read-only.

## Working on the page

- **UC-JOURNEYS-7** I tick a step to pick its issues and changes on the canvas, so the other modules narrow to it; Clear unpicks them, and Pick every step picks every step's references.
- **UC-JOURNEYS-8** I press an issue or change to open it in a page viewer beside Journeys, when the kehikko has one.
- **UC-JOURNEYS-9** I begin the journey of a space that has none, from what Kehikot holds for it.
- **UC-JOURNEYS-10** I write a step on the page (its title, words and references), move it to another place, and remove it.
- **UC-JOURNEYS-11** I close a step with a line or reopen it, set it aside or resume it, and drop it with a line.
- **UC-JOURNEYS-12** I move a step to another journey or let it stand alone, make an epic of a step that stands alone, and take back each of those.
- **UC-JOURNEYS-13** I keep a Done when list on a step and tick its outcomes; a tick completes nothing by itself.
- **UC-JOURNEYS-14** I press Start on a step: Kehikot shows everything the agent would be told, and asks me first.
- **UC-JOURNEYS-15** When a step's conversation says it is done, my Inbox asks me: Close closes the step with the agent's line, Not yet leaves it open.
- **UC-JOURNEYS-16** I edit the kinds of work in Settings › Kinds (a name, the words a step's conversation is told first, a default Done when); four ship, and an epic can name its steps' kind and the words every step keeps to.
- **UC-JOURNEYS-17** On a step's own page in Kehikot, Journeys adds the step's actions, whose turn it is, its Done when and its links.
- **UC-JOURNEYS-18** When an agent talks me through a journey, the page brings the step it is on into view and lights it, with the agent's line beside it.
- **UC-JOURNEYS-19** On a closed issue's card, I say why it closed: done, won't do, duplicate of, or superseded by.

## Agents

- **UC-JOURNEYS-20** An agent reads the journeys of a space and below (`list_journeys`, `get_journey`) and names the first step free to start (`next_step`).
- **UC-JOURNEYS-21** An agent writes a journey: begins it (`create_journey`), writes its steps (`set_step`, `patch_step`, `patch_steps`, `move_step`, `remove_step`), what blocks what (`set_dependency`), its gates (`set_gate`, `remove_gate`) and its prose (`set_journey`).
- **UC-JOURNEYS-22** An agent closes, reopens, sets aside, moves out and drops a step, and makes an epic of a standalone one; a move shows me Take back, and the agent can take it back (`take_back`).
- **UC-JOURNEYS-23** An agent asks Kehikot to start a step (`start_step`); Kehikot asks me, and nothing starts unless I say so. A step that is not a space yet is not started.
- **UC-JOURNEYS-24** A step's own conversation links and unlinks refs, adds notes, ticks its Done when and creates a follow-up step on its own step, each with a Take back, and says `im_done`, which asks me to close it.
- **UC-JOURNEYS-25** An agent reads and edits the kinds of work (`list_kinds`, `set_kind`, `remove_kind`, `move_kind`), each edit shown to me with Take back.
- **UC-JOURNEYS-26** A call that names no space from a conversation Kehikot did not place, or names a folder Kehikot does not vouch for as a project, is refused, and nothing is written.
- **UC-JOURNEYS-27** Journeys offers the `/journey` skill to design a journey, and its text names the tools that write one.
