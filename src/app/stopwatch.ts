/** Counts active time only: it runs while started, not paused, and the tab is visible. */
export class Stopwatch {
  private total: number
  private since: number | null = null

  constructor(elapsedMs: number) {
    this.total = elapsedMs
  }

  get elapsed() {
    return this.total + (this.since === null ? 0 : performance.now() - this.since)
  }

  setRunning(running: boolean) {
    if (running === (this.since !== null)) return
    this.total = this.elapsed
    this.since = running ? performance.now() : null
  }
}
