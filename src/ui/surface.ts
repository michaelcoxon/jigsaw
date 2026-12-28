import type { CSSProperties } from 'react'
import type { Preferences, SurfaceTexture } from '../services/contracts'

export const surfaceColors = [
  { name: 'Green felt', value: '#2f5d4a' },
  { name: 'Navy', value: '#26384f' },
  { name: 'Slate', value: '#4c565b' },
  { name: 'Oak', value: '#a47a4d' },
  { name: 'Stone', value: '#c9c5ba' },
] as const

const noise = (frequency: string, octaves: number, alpha: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><filter id='n' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='${octaves}' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${alpha} 0 0 0 -${alpha * 0.32}'/></filter><rect width='400' height='400' filter='url(#n)'/></svg>`,
  )}")`

const textures: Record<SurfaceTexture, string | undefined> = {
  plain: undefined,
  felt: noise('0.9', 2, 0.75),
  wood: noise('0.006 0.18', 4, 1.1),
}

export const surfaceStyle = ({ surfaceColor, surfaceTexture }: Preferences): CSSProperties => ({
  backgroundColor: surfaceColor ?? 'var(--color-table)',
  backgroundImage: textures[surfaceTexture],
})
