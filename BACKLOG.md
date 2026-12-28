# Backlog

Ideas we have discussed and may build later. Nothing here is committed to. Remove an item once it is built or rejected.

## Back up and restore the whole library

Save every puzzle to one file and restore it on another device or after clearing the browser.

- Unlike sharing a single puzzle, a backup needs tries, times and piece positions.
- Restored times can't be verified. See "Times can be cheated" in `RISKS.md`.
- Decide what happens when a restored puzzle is already in the library.

## Store puzzles in a back end

The storage interfaces in `src/services/contracts.ts` are ready for it. Revisit `RISKS.md` first.

## More piece shapes and 3D styles

The interfaces in `src/core/contracts.ts` allow for both. The new game screen needs a picker once there is more than one
style or shape.

## Decide the running A/B tests

See `ABTESTS.md`. Review the variance test before going to production.
