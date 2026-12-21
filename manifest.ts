import { MANIFEST_KIND, PROTOCOL, manifestSchema, type Manifest } from 'kehikot-module-protocol'
import pkg from './package.json'
/* This module's introduction (protocol 2.57.0): slides the host shows in its introduction dialog. Also
   read as a file from the repository, so a person can watch it before the module runs or is installed. */
import intro from './intro.json'
import { SECTIONS } from './src/section.ts'

/** "How to use" (protocol 2.52.0). Each string one line of plain text. */
export const HELP = {
  summary: 'What has to become true for a user, step by step: the epic laid out as steps, what each waits on, and where every issue and change in it stands.',
  sections: [
    {
      title: 'What it shows',
      points: [
        'The open epic’s journey: its steps in order, each filed under one part of the epic, with the issues and changes it is about and where each stands.',
        'A journey can be a tree: objectives with steps under them, which step waits on which, and phases such as Concepting or Finishing up.',
        'Gates: what a step waits on that is not a step, such as a decision, access, or work with no issue.',
        'The footer says how many steps are done or blocked, which step is next, and how much is picked on the canvas.',
        'With All epics chosen, every epic’s journey in the project, read-only.',
      ],
    },
    {
      title: 'How to use it',
      points: [
        'Design a journey with /journey in Claude Code: the steps, what waits on what, and the phases.',
        'Tick a step to pick its issues and changes on the canvas, so the other modules narrow to what it is about. Clear in the footer unpicks them, and Pick every step, in the View menu, picks every step’s references at once.',
        'Press an issue or change to open it in a page viewer beside it, when the kehikko has one.',
        'On a closed issue’s card, say why it closed: done, won’t do, duplicate of, or superseded by.',
        'Press Start on a step to have an agent begin it: Kehikot shows everything it would be told, and asks first.',
        'Keep a Done when list on a step and tick its outcomes. A tick completes nothing by itself.',
        'When a step’s conversation says it is done, your Inbox asks: Close closes it with the agent’s line, Not yet leaves it open.',
        'Under a step’s more, close it with a line or reopen it, set it aside or resume it, move it to another epic or let it stand alone (with Take back), or drop it with a line. A step that stands alone can be made an epic.',
        'Edit kinds of work in Settings › Kinds: a name, the words a step’s conversation is told first when it starts, and a default Done when. Four ship, and nothing changes until you edit one. An epic can name its steps’ kind and words every step keeps to.',
        'On a step’s own page in Kehikot, Journeys adds its actions at the top (Start or Open its conversation, Set aside or Resume, Close with a line or Reopen), whose turn it is when it needs you, its Done when with ticks, and its links.',
      ],
    },
    {
      title: 'What agents can do',
      points: [
        'Write a journey’s steps (set_step, patch_step, patch_steps, move_step, remove_step), what blocks what (set_dependency), gates (set_gate, remove_gate) and its prose (set_journey).',
        'Read journeys (list_journeys, get_journey) and name the first step free to start (next_step).',
        'Ask Kehikot to start a step (start_step), only within the limits you set in Kehikot’s settings.',
        'Close, reopen, set aside, move out, drop a step and make an epic of a standalone one (close_step, reopen_step, set_aside, move_step_out, drop_step, make_epic). Moves and made epics show you a Take back (take_back for an agent). The step’s conversation is told.',
        'A step’s own conversation can link_ref, unlink_ref, add_note, tick_done_when and create_step on its step, each with a Take back, and im_done, which asks you in your Inbox to close it.',
        'Read and edit the kinds of work (list_kinds, set_kind, remove_kind, move_kind), each edit shown to you with Take back; give a step a kind (kind on set_step or patch_step), and an epic its kind and the words every step keeps to (kind and keeps on set_journey).',
        'Bring the page to the step under discussion with focus_step, with one line beside it. Scrolling or picking takes the page back.',
      ],
    },
    {
      title: 'Rules',
      points: [
        'A journey is written by a person. An agent should read it before proposing work, and say which step is wrong rather than rewrite it.',
        'Journeys are kept in the project, in .kehikot/journeys/journeys.json. Agents change them only through the tools, never by editing the file.',
        'Where an issue stands is read from its tracker by Kehikot; nothing here reads a tracker itself.',
      ],
    },
  ],
}

export const ID = 'kehikot.journeys'
/** The module's version: package.json's, the one place it is written. A release is tagged with it. */
export const VERSION: string = pkg.version

/**
 * The port this app would rather have, said once and beside the name it goes
 * with.
 *
 * It used to be said twice — `--port "${PORT:-7840}"` on the last line of
 * `run.sh` and `Number(process.env.PORT ?? 7840)` in `register.ts` — with
 * nothing keeping the two in step, and a third copy of the number sitting in
 * `~/Library/Application Support/Kehikot/modules` from whenever somebody last ran the second. Moving this
 * app was two edits and a thing to remember.
 *
 * It lives here rather than in `vite.config.ts` because `register.ts` needs it
 * too, and importing a Vite config to read one number would build the whole
 * plugin list and mint this process's write ticket on the way to finding out
 * what to write down.
 *
 * It is a PREFERENCE and not a promise. 7820 through 7960 belong to the other
 * modules on this machine, and if something else holds 7840 when this starts
 * then `serves()` moves to the next free port and rewrites the registration to
 * match — see `kehikot-module-protocol/serve`. A host reads the registry, so the
 * registry is what has to be true; this number is only where to start looking.
 */
export const PREFERRED_PORT = 7840

/**
 * What this app says about itself when a host asks.
 *
 * The manifest is the smallest half of this program and the only half a host
 * ever reads. Everything else here works with nothing on the other end — so
 * read this as a description of the ENRICHMENT, not of the app: it says which
 * tab to give the page, and which ONE question the app would like to be allowed
 * to ask if there is anybody there to ask.
 *
 * ## Why the list of capabilities is eight words long, and what each means
 *
 * Every other module extracted from Kehikot declares `epics:read` and
 * `steps:read`, because the epics are somebody else's and they need to be
 * handed them. This one never declared either, and for `steps:read` the
 * absence is still the whole claim of the extraction. What it does declare is
 * two reads that only a host can answer and the asks that only a host can
 * carry:
 *
 * - **`epics:read` — declared, for one press, and it used not to be.** This
 *   app HOLDS the journeys, and it still never asks a host which epics exist
 *   or draws anything from one: the two answers would have to be reconciled on
 *   screen by a reader who never asked for two. What changed is who owns what.
 *   The owner decided that this app owns an epic's steps, groups and prose and
 *   a host owns its slug, its title and whether it exists; a host now reads
 *   the steps out of this app's record and falls back to its own file only
 *   where there is none. So the FIRST record for an epic cannot be made empty
 *   — it would replace everything the host had been answering with. When a
 *   person begins a journey for an epic this app has no record of, the page
 *   asks `epic.get` once and that answer becomes the record. From a press, and
 *   from nothing else. Refused, the app reads the host's file itself, as its
 *   MCP door has to; see `hostEpic` in `store.ts`.
 * - **`steps:read` — declared for whose turn a step is, and for nothing else.**
 *   `steps.list` is never asked, for the reason it used to keep the word out
 *   and more sharply: the steps are the thing this app is for, and a journeys
 *   app that read its steps over a bridge would be a viewer. What is asked
 *   under it is `steps.status` (protocol 2.119.0): whose turn one step is,
 *   which the host works out from the conversations started for it and the
 *   tracker reading, neither of which this app holds. Only the "Whose turn"
 *   and "Actions" sections of a step's page ask it (`src/section.ts`), and
 *   nothing of it is kept.
 * - **`selection:set` — declared, and it is the one write.** A person ticks a
 *   step and the references it carries become the canvas selection, which the
 *   host broadcasts to every framed module. It is what lets a list of references narrow
 *   to what a journey's steps are about without either module knowing
 *   the other exists — the host does the joining, which is the only reason the
 *   joining can be believed. It is never called except from a press; the essay
 *   on picking in `src/journeys.ts` says why that is the whole design. The
 *   receiving half, `reacts: ['selection']`, is declared below beside its own
 *   reasons.
 * - **`trackers:read` — declared, and it is the one read.** What the trackers
 *   last said about each reference this journey names: a state, a title, the
 *   tracker's own labels, who is on it, which changes say they close it. That
 *   is genuinely somebody else's — the host holds the credentials, reads GitHub
 *   and GitLab once into one shared reading, and hands every module the same
 *   rows. Four apps each polling a tracker is four times the rate limit spent
 *   on one answer and four snapshots disagreeing on one screen. This app
 *   names its refs in the call (`tracker.get({ refs })`), and still does now
 *   that a host reads `journeys.json` for an epic's steps: what a journey
 *   draws is more than the refs a host counts as the epic's — what blocks
 *   what, what settles what, what is merely watched — and the page is the one
 *   that knows which of them it is about to draw. It replaced `live:read`, whose `live.get`
 *   answered for Kehikot's epic and was only as fresh as the last reload.
 *   Without it the page still draws every journey, every step and every
 *   reference; the cards say, in words, that their state cannot be seen from
 *   here.
 * - **`trackers:refresh` — declared, for one press.** The host draws a refresh
 *   control for a page that says `kehikot.refreshable`, and a press — or the
 *   interval a person set — asks the host to read this journey's refs again.
 *   Apart from the read because it SPENDS something: the person's rate limit.
 *   It is sent from that press and from nothing else, never because a page
 *   loaded. The receiving half, `reacts: ['tracker']`, is below.
 * - **`filters:set` — declared, for one press.** This page OFFERS a filter
 *   (`kehikot.filters`, a message that needs no word) built from the shared
 *   ref facets, and the host holds the choice. The method is for the other
 *   direction: a `kehikot.goto` aimed at a card the filter is hiding asks the
 *   host to lift the facets hiding it, because answering `found` for a card
 *   that is not drawn sends a reader nowhere. It is asked from a walk aimed at
 *   this container and from nothing else.
 * - **`disposition:set` — declared, and it is a SHARED write.** On a closed
 *   reference's card a person can say why it closed — done, won't do,
 *   duplicate of, superseded by — and the host keeps that per project, for
 *   every module showing the ref to read. Set from a press and nothing else,
 *   like the selection.
 * - **`content:report` — declared, and it hands nothing over.** A step saved
 *   on this page is said to the host (`content.changed`, for that epic), which
 *   tells every container standing in the project through `context.content` —
 *   a second container of this module, a list of references, this one. The journeys stay
 *   here; only the fact that one moved travels. The receiving half,
 *   `reacts: ['content']`, is below. The MCP door does not say it and cannot:
 *   it is answered by the server process, which has no host to say it to, and
 *   the host sees `.kehikot/journeys/` change and announces that itself.
 * - **`parts:set` — declared, for a person's press on a step.** The list of
 *   an epic's parts is the epic's, and a host from protocol 1.2.0 keeps it
 *   and is its only writer. This app keeps one step for a part, so writing a
 *   new step asks the host to add a part for it, and renaming, moving or
 *   removing a step's part asks for that — `parts.set`, one edit a call, from
 *   the Save, the move or the remove a person pressed and from nothing else.
 *   A host from before that does not know the method, and this app then
 *   keeps the list in its own record as it always did; `keeper.ts` is where
 *   that is decided.
 * - **`stage:report` — not declared.** Saying where work has got to belongs to
 *   whoever is doing it. This app draws a rail; it does not report onto one.
 *   See the note in `page/journeys.ts` about what the rail can and cannot know.
 * - **`view:navigate` — declared, for one press.** A ref that is also in another
 *   epic's journey says so, with a link that opens that journey; framed, that
 *   asks the host to move (`view.goto`, an epic and nothing else), standalone it
 *   opens the journey here. Being walked TO (`kehikot.goto` arriving) still needs
 *   no declaration; this is only the asking.
 * - **Tracker access — not declared, and there is no capability for it.** This
 *   app never speaks to GitHub or GitLab, holds no credential, and has no code
 *   path that could.
 * - **No extensions.** Emitting a notification every time a step body is edited
 *   is a panel full of noise, and `consumes` is not implemented anywhere yet,
 *   so declaring it would be declaring an intention this app cannot act on.
 *
 * And per the protocol's own README: a declaration is not a request and is not
 * answered. The host refuses whatever it likes at every call whatever is
 * written here, so the page is built to be refused — `live` arriving is drawn
 * as enrichment, and its absence is drawn as absence rather than as "closed".
 *
 * ## The mode, and the word that changed under it
 *
 * One epic-scoped mode, which becomes an ordinary tab in the mode row beside
 * every other module's. There is no privileged read, no special case and no
 * back door: this is the panel Kehikot is named after, arriving through the
 * same door as everything else.
 *
 * `scope: 'epic'` where protocol 1 said `journey`. That rename is what raised
 * the protocol number, and it is not cosmetic here: an epic-scoped mode is told
 * which epic is open by `kehikot.context`, on load and on every switch, and
 * that is the only inbound channel carrying WHERE the reader is standing. The
 * word this app uses for its own stored documents is still `journey` — see the
 * note at the top of `page/journeys.ts` on why the wire's vocabulary is
 * translated at the wire rather than pushed down into the store.
 *
 * ## Storage, and why THIS module asks for it when the others do not
 *
 * `storage: true` makes the host frame this page with `allow-same-origin`, so
 * it keeps its real origin instead of running opaque. A module that holds
 * nothing declares `false` and is right to: it holds nothing, they ask the host for
 * everything, and an origin would be a thing they had no use for.
 *
 * This module is different in the one way that matters — it OWNS its journeys,
 * serves them from its own `/api`, and takes writes. Opaque, that combination
 * has a hole in it that took a while to see:
 *
 *   - An opaque page's fetches to its own `/api` are CROSS-origin, because its
 *     origin is `null` and matches nothing. So the server has to answer with
 *     permissive CORS or the app cannot read its own journeys.
 *   - Permissive CORS means any page anywhere can read this origin. Including
 *     `/app`. Including the write ticket embedded in it. A page somebody
 *     happened to visit could take that ticket off loopback and write here.
 *
 * That is not a weakness in the ticket; the ticket was never an authorization
 * check. It is what happens when a program that holds data is given no origin
 * to hold it under. Declaring storage closes it at the root: with a real origin
 * this page's scripts and its `/api` calls are ordinary same-origin requests,
 * no CORS header is sent at all, and a stranger reading `/app` gets nothing
 * back.
 *
 * The sandbox is weakened by exactly what that costs, which is little here. The
 * origin this page regains is `127.0.0.1:7840`; the host is on
 * `127.0.0.1:4181`. Different ports are different origins, so the page still
 * cannot reach into the host — it can only reach itself, which is all it asked
 * for.
 */
export const MANIFEST: Manifest = manifestSchema.parse({
  kind: MANIFEST_KIND,
  /**
   * Parsed rather than shipped as a bare object.
   *
   * The protocol package is explicit that its schemas are a convenience and
   * never the host's check — the host runs its own copy over what arrives on
   * the wire. That cuts both ways: running it HERE is the cheapest way for this
   * app to learn it has written a manifest no host will accept, and to learn it
   * when this file is imported rather than from a host's refusal in somebody
   * else's log.
   */
  protocol: PROTOCOL,
  id: ID,
  name: 'Journeys',
  /* The icon a host draws beside the name: a key of the protocol's module icons, never a path
     or URL; the same key Kehikot's official list gives it. */
  icon: 'lucide:route',
  version: VERSION,
  /* Where a host files this module in its list, most fitting first. */
  tags: ['planning'],
  summary: 'What has to become true for a user, step by step, and where every piece of it stands.',
  /**
   * What an agent should do about this module, given that it is here.
   *
   * Not the summary: that says what this IS, for a person deciding whether to
   * place it. This says what its PRESENCE OBLIGES, and a host composes it into
   * the prompt every agent on the canvas is handed — attributed to this module,
   * because it is this module's claim rather than the host's.
   */
  guidance:
    'This epic has a journey: an ordered account, written by a person, of what has to become true ' +
    'for a user. Read it before proposing work — the order is deliberate, and a step taken out of ' +
    'order is usually a step taken twice. Do not invent steps to match what you have already ' +
    'built. If the journey is wrong, name the step that is wrong and say why, and leave the ' +
    'rewriting to whoever wrote it.',
  /* "How to use" (protocol 2.52.0), and the introduction (protocol 2.57.0). */
  help: HELP,
  intro,
  entry: '/app',
  /* What its content belongs to (protocol 2.29.0): one mode per scope, the default first. */
  modes: [
    { id: 'journeys', label: 'Journeys', scope: 'epic', scopeSays: 'the journey of the open epic, its steps editable' },
    { id: 'all', label: 'All epics', scope: 'project', scopeSays: 'every journey of this project, grouped by epic, read-only' },
  ],
  mcp: {
    url: '/mcp',
    transport: 'http',
    about: 'The journeys and their steps: read one, write a step, say what blocks what, and point the page at the step a conversation is on (`focus_step`).',
  },
  extensions: { emits: [], consumes: [] },
  /**
   * What this page DOES with the context it is handed, which is the receiving
   * half of the selection and a claim rather than a request.
   *
   * `selection`, because the program genuinely moves: `showSelection` in
   * `src/journeys.ts` scrolls to and marks the first picked reference this
   * page is showing, and has done since the canvas started broadcasting one.
   * It was not declared before, which left the manifest saying less than the
   * program did — a registry reading it could name a list of references as a provider
   * and nobody as the module it provided to, when this one was scrolling on
   * every pick. The protocol's essay on `reacts` is the test for the word:
   * tick it only if the program moves, and it does.
   *
   * `dispositions`, because a mark arriving moves this page too: the card
   * says whose word it is, the rail and the step's "done" are recomputed from
   * it, and the filter's counts change. See `standing` in `src/live/lookup.ts`.
   *
   * `tracker`, because the shared reading moving moves this page: when
   * `context.tracker.at` changes — a press here, in another container, or the
   * project's schedule — `fill` in `src/journeys.ts` re-asks `tracker.get`
   * and the cards, rails and steps are redrawn from what it answers, and
   * while `refreshing` is true the page says the states are about to change.
   *
   * `content`, because the journey itself moving moves this page: when the
   * entries of `context.content` for this module and the open epic change —
   * a step set through the MCP door below, another container saving, an edit
   * to `journeys.json` — `readAgain` in `src/journeys.ts` reads the open
   * journey again and swaps it in where the reader is standing. Until this
   * was declared and done, a step an agent wrote was on disk and not on the
   * page until somebody reloaded the window.
   *
   * `parts`, because a person pointing the canvas at some of the epic's parts
   * moves this page: a step is the step of one part, and only the steps of
   * the picked parts are drawn. Nothing announces it; a journey the pick left
   * no step of says the protocol's one sentence where the steps would be. See
   * `src/focus.ts` for the rule. With nothing picked the page is exactly what
   * it was. It never sets the PICK: that is the host's own control. (What it
   * may ask to change is the list, under `parts:set` below.)
   *
   * Not `passage`. Nothing here reads one.
   */
  reacts: ['selection', 'dispositions', 'tracker', 'content', 'parts'],
  declares: {
    protocol: `>=${PROTOCOL} <${PROTOCOL + 1}`,
    /**
     * `selection:set` is the second word here, and it is a SHARED write. A
     * person ticks a step and the references that step carries go onto the
     * canvas selection, where every framed module is told — that is what the
     * protocol's own sentence for the capability says, and it is the reason
     * the word is spelled out for somebody deciding whether to run this
     * program. It is sent from a press and from nothing else: not from a
     * render, not from a context, not when the epic changes. See the essay on
     * picking in `src/journeys.ts` for why that restriction is the point.
     *
     * `content:report` is the last, and it reads nothing: it is this app
     * telling the host that a journey it keeps has changed, so the host can
     * tell every container on that epic. Sent once a step saved on the page
     * has been kept — see `report` in `src/journeys.ts`.
     *
     * `epics:read` is the one that was pointedly absent, and it is here for
     * one question asked once: what the host holds for an epic, at the moment
     * a person begins a journey for it. The essay at the top of this file has
     * the argument. Nothing is drawn from it.
     *
     * `parts:set` asks the host to edit the epic's list of parts — add,
     * rename, move, remove — for the step a person has just saved, moved or
     * removed. A write into the epic, told to every module.
     */
    uses: [
      'trackers:read',
      'trackers:refresh',
      'selection:set',
      'filters:set',
      'disposition:set',
      'content:report',
      'epics:read',
      'parts:set',
      'view:navigate',
      /* A reference's link goes to the canvas, where a module that shows pages opens it (protocol 2.16.0), not a new tab. */
      'address:open',
      /* The kept view (protocol 2.70.0): the container's scroll and header toggles, kept by the host. */
      'state:keep',
      /* Which module runs work per issue (`work.status`, protocol 2.81.0): the server finds it through
         the host and asks it for each step's stage (`work.ts`), never naming it. */
      'services:read',
      /* Start on a step (protocol 2.116.0): the host is asked to have an agent started, from a person's
         press on the page, whose dialog the host shows every time, or for the conversation that called
         `start_step` at the MCP door. Never which agent, where, or how many: those are the host's. A host
         from before 2.116.0 does not frame a module that declares this, so it is released after the app. */
      'services:call',
      /* A step's life (`life.ts`): closing, reopening, dropping a step and making an epic of one tell the
         step's conversation, from the server, through the host's messages (`messages.tell`, protocol
         2.75.0), to the step's place. Any agent module's conversation there is told the same. */
      'agents:message',
      /* Tools a step's own conversation calls about its step (`stepTools.ts`, protocol 2.124.0): each change is a
         row on the step's record, which the host keeps (`record.add`, with the caller's token). */
      'steps:record',
      /* The tree of spaces (`spaces.tree`, protocol 2.89.0): on a project Kehikot keeps as a tree, which space keeps
         which journey, and the server's doors ask it to find each space's in its own folder (`spaces.ts`). */
      'spaces:read',
      /* "I'm done" from a step's conversation (`im_done`): the page reports each open ask to the person's Inbox
         (`activity.set`), with Close and Not yet on the step. */
      'activity:report',
      /* Whose turn a step is (`steps.status`, protocol 2.119.0), for the sections of a step's page (`src/section.ts`).
         Never `steps.list`: the steps are this app's own. See the essay above. */
      'steps:read',
    ],
    /* Open a step's conversation from its page (`view.goto { show: agent-session }`, protocol 2.28.0): whichever
       agent module keeps it shows it, named by nobody. */
    navigates: ['show'],
    storage: true,
    /*
     * What this module publishes for every other one to read (protocol 2.21.0): an epic's steps, as
     * the protocol's plan in `.kehikot/journeys/steps.json` (`plans.ts`). A host answers `steps.list`
     * from it, and a skill that needs "a module that keeps an epic's steps" finds it by this word.
     */
    provides: ['steps'],
    /*
     * "All epics" (protocol 2.9.0): with `context.scope: 'project'` the page lists every journey of
     * the project, grouped by epic, read-only — a step is edited with its epic open, because a
     * step's part and its tracker states belong to one epic. See `src/view/everything.tsx`.
     * Deprecated by the `project` mode above (protocol 2.29.0), which a host from 2.29.0 reads and
     * lets the person pick per container; kept so a host before it still shows "All epics" here.
     */
    scopes: ['epic', 'project'],
  },
  /* Sections beside a step's record on its own page (protocol 2.124.0): each is this page at a view of its own,
     drawing one part of the step (`src/section.ts`). */
  sections: SECTIONS,
  health: '/healthz',
  /* What this module provides to others (protocol 2.85.0), found through `services.find`, never by id.
     It is the only writer of `.kehikot/journeys/`. */
  services: {
    'module.folders': {
      name: 'Journeys',
      folders: [{ folder: 'journeys', says: 'The journeys of each epic: their steps, gates and prose, and the steps and parts published for other modules.' }],
    },
    /* What an agent asked to do one step is told, built from the plan alone (`briefDoor.ts`): for the host only, which
       asks it before a space's own orchestrating starts a step. A protocol that does not name it carries it as it came. */
    'steps.brief': { brief: '/api/brief' },
    'steps.decision': { answer: '/api/decision/answer' },
  },
})
