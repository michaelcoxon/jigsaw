# Accepted risks

Weaknesses we know about and have chosen to live with for now. Revisit each one when its trigger happens.

## Times can be cheated

**Accepted:** 28 December 2026

**The risk:** A player can record a shorter time than they earned. For example, they can:

- study a new puzzle for as long as they like, because the clock waits for the first move
- edit the times or progress in browser storage directly

Pausing hides the pieces, and opening a paused puzzle from the list doesn't start its clock, so those don't help much.

**Why it's fine today:** Times stay on the player's own device and are only compared with their own. They'd only be cheating themselves.

Exported puzzle files never include times, so they can't pass a false one on.

**Revisit when:** a back end stores times, times are compared between players, or an import (such as a library backup) includes times. From then on, treat any time or progress sent by the app as unverified.
