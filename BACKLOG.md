# Backlog

Ideas we have discussed and may build later. Nothing here is committed to. Remove an item once it is built or rejected.

## Back up and restore the whole library

Save every puzzle to one file and restore it on another device or after clearing the browser.

- Unlike sharing a single puzzle, a backup needs tries, times and piece positions.
- Restored times can't be verified. See "Times can be cheated" in `RISKS.md`.
- Decide what happens when a restored puzzle is already in the library.

## Store puzzles in a back end

The storage interfaces in `src/services/contracts.ts` are ready for it. Revisit `RISKS.md` first.

## More piece shapes and styles

The interfaces in `src/core/contracts.ts` allow for both. The new game screen needs a picker once a source has more than one
style or shape.

## Before 3D puzzles are released

- Play the 50-piece helmet to the end on a real phone.
- Decide that the cut and the `.jigsaw3d` format are final, then add saved samples to the tests.
- Pieces that hold several thin parts, such as hoses, can be made of separate bits with nothing between them. Decide whether that is fine.

## Compressed 3D models

Models using Draco, Meshopt or KTX2 are refused with a message. Supporting them means shipping their decoders.

## Harder 3D mode

Pieces always lie the right way round. A harder mode could have the player turn them.

## Decide the running A/B tests

See `ABTESTS.md`. Review the variance test before going to production.
