export type V3 = readonly [number, number, number]

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
/** a + b × k */
export const along = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const length = (a: V3) => Math.sqrt(dot(a, a))
export const distance = (a: V3, b: V3) => length(sub(a, b))
export const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
/** Falls back when there is no direction to keep. */
export function unit(a: V3, fallback: V3 = [0, 1, 0]): V3 {
  const l = length(a)
  return l > 1e-12 ? scale(a, 1 / l) : fallback
}
/** The part of `a` that is at right angles to the unit vector `n`. */
export const across = (a: V3, n: V3): V3 => along(a, n, -dot(a, n))
export const at = (list: ArrayLike<number>, i: number): V3 => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]]
