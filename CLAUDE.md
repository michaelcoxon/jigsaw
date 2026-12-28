# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Rules

- Claude has no git write permissions. This covers only commits and syncing with a remote (push, pull and similar). Leave finished work uncommitted: the owner reviews it manually before committing.
- Every A/B test explains itself on the screen or feature being tested: what is being compared, why, and how to decide. `ComparisonNote` in `src/ui/History.tsx` is the example to follow.

## Architecture

Client-side jigsaw app. Everything replaceable sits behind an interface, because other piece shapes, 3D styles and a back end are planned. Keep it that way: UI and core code import contracts, not implementations.

- `src/core/contracts.ts`: puzzle interfaces (`EdgeShape`, `CutLayout`, `PuzzleStyle`, `Game`). `src/styles/classic2d` implements them; `src/styles/registry.ts` lists styles.
- `src/services/contracts.ts`: storage, image import and sound interfaces, all storage async. `src/services/browser` implements them; `src/services/index.ts` is the only place that picks implementations.
- `src/app/library.ts`: rules for puzzles and tries; writes through to storage.
- `src/ui`: React. `PlayScreen` is keyed by try id, so each try gets a fresh game and stopwatch.

## Gotchas

- Saved puzzles store a seed and settings, not outlines. Changing the maths or the order of random draws in an existing shape or layout re-cuts saved puzzles; add a new id instead.
- Connector limits in `knobEdge.ts` stop knobs colliding inside a piece. After changing them, run the "outlines never cross themselves" unit test.
- The two views in `History.tsx` are a deliberate trial. Keep both, and `ComparisonNote`, until the user picks one.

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
