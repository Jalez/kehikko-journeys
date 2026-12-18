# Journeys — notes for agents

## Behaviour is tested end to end

- What the module does is tested by end-to-end scenarios against the real module. There are no unit or
  integration tests: new behaviour comes with its scenario.
- The use cases are `docs/use-cases.md` (`UC-JOURNEYS-n`; an id is for good). Each is walked by a hand-written
  scenario in `behaviour/*.feature`, tagged `@UC-JOURNEYS-n`, or is on `behaviour/uncovered.json`, which only
  shrinks. `bun test` (`bun run test`) plays them with the protocol's `runFeatures` (`behaviour/features.test.ts`)
  against the real module in a temporary project (`behaviour/world.ts`: the door through `doors.ts`'s `answer`
  with the conversation's place token, the page through its own routes and its own rules in `src/`) and the
  protocol's stand-in Kehikot (`fakeKehikot`, `kehikot-module-protocol/testing`), held to Journeys' manifest.
  Steps say what the person or the agent can tell, never layout.
- What only a picture shows (sizes, the frame never blank, nothing wider than the container) is the visual shots'
  (`visual/`, `.github/workflows/visual.yml`). There is no `test/` folder. `bun run check:rows` (CI's `rows`
  job) holds `kehikot.rows.json` to what the page declares; `health.json` is the code-health record, which only goes down.

## Releasing

Kehikot installs and updates this module from its GitHub releases, not from `main`.
Nobody tags by hand: merging the version bump is the release.

1. Bump `version` in `package.json` (semver). It is the only place the version
   is written: the manifest reads it.
2. Write `notes/<version>.md`: what a person notices (see `notes/README.md`).
3. Open a PR with both; merge it.
4. On that push to `main`, `.github/workflows/release.yml` (the shared
   `module-release.yml` in Jalez/kehikko-desktop) sees that `package.json`'s
   version is newer than the latest `v*` tag and that the notes exist, creates
   the annotated tag `v<version>` on the merge commit, checks the notes,
   typechecks and tests, then publishes the release "Journeys <version>" in the
   same run. A push that keeps the version releases nothing; a newer version
   without notes fails the run. If a check fails nothing is published: fix it
   in a PR with a newer version.
