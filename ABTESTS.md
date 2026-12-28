# A/B tests

Tests that are still running. Each one is in the app's Tests panel (`src/ui/TrialsPanel.tsx`), which explains what to compare.

When a test is decided, keep the winner, then remove the other options, the test's section in the panel, and its entry here.

## Variance within a puzzle

- **Question:** how far should each edge stray from the chosen shape settings?
- **Options:** ±0% to ±100%
- **Default:** ±14%
- **Where:** new puzzle screen, and while playing (for new puzzles only)
- **Status:** happy for now. Will review before prod.

If the slider goes, keep the `spread` value itself: saved puzzles need it to cut the same pieces.

## Seams between joined pieces

- **Question:** how much of the cut should show once pieces join?
- **Options:** Full, Faint, None
- **Default:** Faint
- **Where:** while playing
- **Status:** undecided. Faint was made a little darker on 2026-12-28.

## Bevel strength

- **Question:** how rounded should the edge of a piece look?
- **Options:** Sharp (the original), Soft, Softer
- **Default:** Soft
- **Where:** while playing
- **Status:** undecided
