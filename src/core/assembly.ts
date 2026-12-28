import type { GameSnapshot, JoinRule, PieceLinks } from './contracts'

export interface Group<Pose> {
  id: number
  pose: Pose
  pieces: number[]
}

/** Which pieces are joined and where each joined group sits. Knows nothing about drawing. */
export class Assembly<Pose, Piece extends PieceLinks = PieceLinks> {
  /** Back to front. */
  private order: Group<Pose>[]
  private groupOf: Group<Pose>[] = []

  private pieces: readonly Piece[]
  private rule: JoinRule<Pose, Piece>

  constructor(pieces: readonly Piece[], rule: JoinRule<Pose, Piece>, groups: Group<Pose>[]) {
    this.pieces = pieces
    this.rule = rule
    this.order = groups
    for (const group of groups) for (const p of group.pieces) this.groupOf[p] = group
  }

  static fromPoses<Pose, Piece extends PieceLinks>(pieces: readonly Piece[], rule: JoinRule<Pose, Piece>, poses: Pose[]) {
    return new Assembly(
      pieces,
      rule,
      poses.map((pose, id) => ({ id, pose, pieces: [id] })),
    )
  }

  /** Returns null when the snapshot does not match this cut. */
  static restore<Pose, Piece extends PieceLinks>(
    pieces: readonly Piece[],
    rule: JoinRule<Pose, Piece>,
    snapshot: GameSnapshot,
  ): Assembly<Pose, Piece> | null {
    const saved = snapshot.groups as { pose: Pose; pieces: number[] }[] | undefined
    if (snapshot.version !== 1 || !Array.isArray(saved)) return null
    const seen = new Set(saved.flatMap((g) => g.pieces))
    if (seen.size !== pieces.length || pieces.some((p) => !seen.has(p.id))) return null
    return new Assembly(
      pieces,
      rule,
      saved.map((g) => ({ id: g.pieces[0], pose: g.pose, pieces: [...g.pieces] })),
    )
  }

  get groups(): readonly Group<Pose>[] {
    return this.order
  }

  get progress() {
    return this.pieces.length < 2 ? 1 : (this.pieces.length - this.order.length) / (this.pieces.length - 1)
  }

  get isComplete() {
    return this.order.length === 1
  }

  groupContaining(piece: number) {
    return this.groupOf[piece]
  }

  raise(group: Group<Pose>) {
    this.order = [...this.order.filter((g) => g !== group), group]
  }

  /**
   * Joins everything that now fits and returns the pieces that were added to the group.
   * The side with fewer pieces moves to the other, so a large section never shifts to meet
   * a loose piece. When they are equal, the group that was just dropped moves.
   */
  settle(group: Group<Pose>, tolerance: number): number[] {
    const added: number[] = []
    for (let match = this.findFit(group, tolerance); match; match = this.findFit(group, tolerance)) {
      if (match.pieces.length >= group.pieces.length) group.pose = match.pose
      for (const p of match.pieces) this.groupOf[p] = group
      group.pieces.push(...match.pieces)
      added.push(...match.pieces)
      this.order = this.order.filter((g) => g !== match)
    }
    // Large sections go to the back so they never hide loose pieces.
    this.order.sort((a, b) => b.pieces.length - a.pieces.length)
    return added
  }

  snapshot(): GameSnapshot {
    return { version: 1, groups: this.order.map(({ pose, pieces }) => ({ pose, pieces: [...pieces] })) }
  }

  /** The heaviest group that fits, so that the others then move to it. */
  private findFit(group: Group<Pose>, tolerance: number) {
    let best: Group<Pose> | null = null
    for (const p of group.pieces) {
      for (const n of this.pieces[p].neighbours) {
        const other = this.groupOf[n]
        if (other === group || other.pieces.length <= (best?.pieces.length ?? 0)) continue
        if (this.rule.fits(group.pose, other.pose, tolerance, [this.pieces[p], this.pieces[n]])) best = other
      }
    }
    return best
  }
}
