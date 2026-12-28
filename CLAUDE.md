# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Rules

- Claude has no git write permissions. This covers only commits and syncing with a remote (push, pull and similar). Leave finished work uncommitted: the owner reviews it manually before committing.
- Every A/B test explains itself on the screen or feature being tested: what is being compared, why, and how to decide. The `Trial` sections in `src/ui/TrialsPanel.tsx` are the example to follow.

## Architecture

Client-side jigsaw app. Everything replaceable sits behind an interface, because other piece shapes, 3D styles and a back end are planned. Keep it that way: UI and core code import contracts, not implementations.

- `src/core/contracts.ts`: puzzle interfaces (`EdgeShape`, `CutLayout`, `PuzzleStyle`, `Game`). `src/styles/classic2d` implements them; `src/styles/registry.ts` lists styles.
- `src/services/contracts.ts`: storage, image import and sound interfaces, all storage async. `src/services/browser` implements them; `src/services/index.ts` is the only place that picks implementations.
- `src/app/library.ts`: rules for puzzles and tries; writes through to storage.
- `src/ui`: React. `PlayScreen` is keyed by try id, so each try gets a fresh game and stopwatch.

## Gotchas

- Saved puzzles store a `PuzzleDefinition` (seed, settings and picture size), not outlines, so existing definitions must keep cutting the same pieces. Extend shapes by adding settings: never change a setting's unit, only its range, and give each new one a `whenMissing` that returns what the shape did before. Take new random draws after the existing ones. `tests/unit/savedCuts.spec.ts` guards this; fix the code, not its hashes.
- The "Shape variance" slider only sets other values, listed in `EdgeShape.variance`; it isn't stored itself.
- `settle` in `gridLayout.ts` stops connectors colliding inside a piece: it redraws the edges involved with a higher `calm`. Its order and thresholds, and how `knobEdge.ts` responds to `calm`, are part of every saved cut. Puzzles without the hidden `fitted` setting use the older shared limit in `reach`. After changing any of these, or a setting's range, run the "outlines never cross themselves" and saved-cut unit tests.
- Stored puzzles from older versions pass through `src/services/upgrade.ts`. Extend it when `PuzzleRecord` changes shape.
- A puzzle is one picture and one cut, and is immutable apart from its name, background and tries. Anything that would change its pieces makes a new puzzle, so an export always recreates it exactly.
- `src/app/puzzleFile.ts` reads and writes `.jigsaw` files: a JPEG with the definition in an APP15 block. Files come from strangers, so validate every value. Refuse unknown settings instead of skipping them, because skipping one cuts different pieces.
- Gameplay trials live in `TrialsPanel.tsx` and can be switched while playing. Keep every option until the user picks one.
- `RISKS.md` lists weaknesses the owner has accepted. Read it before adding a back end, sharing or import.
- `BACKLOG.md` holds ideas discussed but not scheduled. Add to it when the owner puts something off.

## Commands

- `npm run dev`: Vite dev server
- `npm run build`: typecheck, then build to `dist/`
- `npm run typecheck`: typecheck only (covers `src`, `tests` and the root config files)
- `npm test`: all Playwright projects
- `npx playwright test --project=unit`: one project (`unit`, `desktop` or `mobile`)
- `npx playwright test tests/unit/foo.spec.ts -g "name"`: a single file or test

There is no linter or formatter configured.

## Stack

React 19, TypeScript, Vite and Tailwind CSS v4. Tailwind runs through `@tailwindcss/vite`, so there is no `tailwind.config` or PostCSS config: the stylesheet needs `@import "tailwindcss"`, and theme customisation goes in CSS.

`verbatimModuleSyntax` is on, so type-only imports must use `import type`.

## Tests

Playwright is the only test runner, for unit tests as well as end-to-end tests. The file's location decides how it runs, and a spec outside these two folders is silently not matched by any project:

- `tests/unit/**/*.spec.ts`: the `unit` project, for logic that needs no browser page
- `tests/e2e/**/*.spec.ts`: runs twice, as `desktop` (Desktop Chrome) and `mobile` (Pixel 7), so e2e tests must work with both viewports and with touch

Every run, including unit-only, starts the dev server on port 5199 or reuses whatever is already listening there. If results look stale, check for a leftover server on that port.

The board is a canvas, so e2e tests find pieces through `window.__jigsaw` (dev builds only) and drag them with real mouse input. Reuse the `start`, `joinTo` and `solve` helpers in `tests/e2e/jigsaw.spec.ts`.

Vite refuses a second dev server for the same project. The test server gets around this with `--bypass-lock` and its own cache folder (`E2E=1`), so tests can run while the user's `npm run dev` is open. Don't stop the user's server.
